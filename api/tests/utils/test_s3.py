import pytest
import secrets
from contextlib import asynccontextmanager
from src.utils.s3 import S3, Credentials
from collections.abc import AsyncIterator, AsyncGenerator
from aiobotocore.stub import AioStubber
from aiobotocore.session import get_session
from botocore.exceptions import ClientError
from types_aiobotocore_s3.client import S3Client


@pytest.fixture
async def s3(monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[tuple[S3, AioStubber]]:
    """Supply one local S3 client with validated responses and no network requests.

    Yields:
        The S3 adapter and active response stubber for the isolated local client.

    """
    # Keep explicit dummy credentials and a loopback endpoint independent of host AWS settings.
    credentials = Credentials("access", secrets.token_urlsafe(32))
    session = get_session()
    async with session.create_client(
        "s3",
        region_name="us-east-1",
        endpoint_url="http://127.0.0.1:1",
        aws_access_key_id=credentials.access_key,
        aws_secret_access_key=credentials.secret_key,
    ) as client:
        # Keep the real storage adapter while replacing its network client.
        storage = S3("http://127.0.0.1:1", credentials)

        # Stub S3 operations while retaining the real botocore request contract.
        stubber = AioStubber(client)

        # Replace only the transport lifetime; production operations and paginators remain real.
        @asynccontextmanager
        async def stubbed_client(_self: S3) -> AsyncGenerator[S3Client]:
            """Yield the client owned by this test's fixture.

            Yields:
                The stubbed S3 client for this fixture's transport scope.

            """
            yield client

        monkeypatch.setattr(S3, "client", stubbed_client)
        with stubber:
            yield storage, stubber

            # Require every test to consume its complete expected request sequence.
            stubber.assert_no_pending_responses()


@pytest.mark.parametrize("creation_error_code", [None, "BucketAlreadyOwnedByYou"], ids=["new-bucket", "owned-bucket"])
async def test_prepare_bucket_protects_new_and_existing_buckets(s3: tuple[S3, AioStubber], creation_error_code: str | None) -> None:
    """Protect new and existing buckets with the same public-access configuration."""
    # Arrange
    storage, stubber = s3
    if creation_error_code is None:
        stubber.add_response("create_bucket", {}, {"Bucket": "org-bucket"})
    else:
        stubber.add_client_error("create_bucket", creation_error_code, expected_params={"Bucket": "org-bucket"})
    stubber.add_response(
        "put_public_access_block",
        {},
        {
            "Bucket": "org-bucket",
            "PublicAccessBlockConfiguration": {
                "BlockPublicAcls": True,
                "IgnorePublicAcls": True,
                # Bucket policies and public grants remain blocked on replay too.
                "BlockPublicPolicy": True,
                "RestrictPublicBuckets": True,
            },
        },
    )

    contents = [{"Size": 42}] if creation_error_code else []
    stubber.add_response("list_objects_v2", {"Contents": contents}, {"Bucket": "org-bucket"})

    # Act
    usage = await storage.prepare_bucket("org-bucket")

    # Assert
    assert usage == (42 if creation_error_code else 0)


async def test_create_bucket_propagates_public_access_block_errors(s3: tuple[S3, AioStubber]) -> None:
    """Never swallow protection failures as tolerated bucket-creation errors."""
    # Arrange
    storage, stubber = s3
    stubber.add_client_error("create_bucket", "BucketAlreadyExists", expected_params={"Bucket": "org-bucket"})
    stubber.add_client_error(
        "put_public_access_block",
        "BucketAlreadyOwnedByYou",
        expected_params={
            "Bucket": "org-bucket",
            "PublicAccessBlockConfiguration": {
                "BlockPublicAcls": True,
                "IgnorePublicAcls": True,
                "BlockPublicPolicy": True,
                "RestrictPublicBuckets": True,
            },
        },
    )

    # Act
    with pytest.raises(ClientError) as error:
        await storage.prepare_bucket("org-bucket")

    # Assert
    assert error.value.operation_name == "PutPublicAccessBlock"
    assert error.value.response.get("Error", {}).get("Code") == "BucketAlreadyOwnedByYou"


async def test_create_bucket_propagates_unexpected_creation_errors(s3: tuple[S3, AioStubber]) -> None:
    """Surface unexpected creation failures without attempting public-access configuration."""
    # Arrange
    storage, stubber = s3
    stubber.add_client_error("create_bucket", "AccessDenied", expected_params={"Bucket": "org-bucket"})

    # Act
    with pytest.raises(ClientError) as error:
        await storage.prepare_bucket("org-bucket")

    # Assert
    assert error.value.response.get("Error", {}).get("Code") == "AccessDenied"


DELETE_PREFIX_ERRORS = [pytest.param("NoSuchBucket", False, id="missing-bucket"), pytest.param("AccessDenied", True, id="unexpected-error")]


@pytest.mark.parametrize(("error_code", "should_raise"), DELETE_PREFIX_ERRORS)
async def test_delete_prefix_tolerates_only_missing_bucket(s3: tuple[S3, AioStubber], error_code: str, *, should_raise: bool) -> None:
    """Treat cleanup of an already removed bucket as success and surface other failures."""
    # Arrange
    storage, stubber = s3
    stubber.add_client_error("list_multipart_uploads", error_code, expected_params={"Bucket": "org-bucket", "Prefix": "solutions/abc/"})

    # Act
    if should_raise:
        with pytest.raises(ClientError) as error:
            await storage.delete_prefix("org-bucket", "solutions/abc/")

        # Assert the permission failure is not confused with a missing bucket.
        assert error.value.response.get("Error", {}).get("Code") == "AccessDenied"
    else:
        await storage.delete_prefix("org-bucket", "solutions/abc/")


async def test_delete_prefix_batches_thousand_identifiers(s3: tuple[S3, AioStubber]) -> None:
    """Abort pending uploads and delete every version and marker in bounded batches."""
    # Arrange
    storage, stubber = s3
    versions = [{"Key": f"solutions/abc/{index}", "VersionId": f"v{index}"} for index in range(1001)]
    marker = {"Key": "solutions/abc/deleted", "VersionId": "marker-1"}
    stubber.add_response(
        "list_multipart_uploads",
        {"Uploads": [{"Key": "solutions/abc/upload", "UploadId": "upload-1"}]},
        {"Bucket": "org-bucket", "Prefix": "solutions/abc/"},
    )
    stubber.add_response("abort_multipart_upload", {}, {"Bucket": "org-bucket", "Key": "solutions/abc/upload", "UploadId": "upload-1"})
    stubber.add_response(
        # Prefix deletion must include historical versions and delete markers.
        "list_object_versions",
        {"Versions": versions, "DeleteMarkers": [marker]},
        {"Bucket": "org-bucket", "Prefix": "solutions/abc/"},
    )
    stubber.add_response("delete_objects", {}, {"Bucket": "org-bucket", "Delete": {"Objects": versions[:1000], "Quiet": True}})
    stubber.add_response("delete_objects", {}, {"Bucket": "org-bucket", "Delete": {"Objects": [versions[1000], marker], "Quiet": True}})

    # Act
    await storage.delete_prefix("org-bucket", "solutions/abc/")


async def test_delete_prefix_raises_on_partial_failures(s3: tuple[S3, AioStubber]) -> None:
    """Report partial S3 deletions instead of returning success."""
    # Arrange
    storage, stubber = s3
    stubber.add_response("list_multipart_uploads", {}, {"Bucket": "org-bucket", "Prefix": "solutions/abc/"})
    stubber.add_response(
        "list_object_versions",
        {"Versions": [{"Key": "solutions/abc/file", "VersionId": "v1"}], "DeleteMarkers": []},
        {"Bucket": "org-bucket", "Prefix": "solutions/abc/"},
    )
    stubber.add_response(
        "delete_objects",
        # S3 can report per-object deletion failure in an otherwise successful response.
        {"Errors": [{"Key": "solutions/abc/file", "Code": "AccessDenied"}]},
        {"Bucket": "org-bucket", "Delete": {"Objects": [{"Key": "solutions/abc/file", "VersionId": "v1"}], "Quiet": True}},
    )

    # Act and assert
    with pytest.raises(RuntimeError, match="S3 failed to delete 1 objects"):
        await storage.delete_prefix("org-bucket", "solutions/abc/")


@pytest.mark.parametrize("missing_field", ["Key", "UploadId"])
async def test_delete_rejects_incomplete_uploads(s3: tuple[S3, AioStubber], missing_field: str) -> None:
    """Never report successful cleanup when an upload cannot be identified."""
    # Arrange
    storage, stubber = s3
    upload = {"Key": "file", "UploadId": "upload-1"}
    del upload[missing_field]
    stubber.add_response("list_multipart_uploads", {"Uploads": [upload]}, {"Bucket": "org-bucket", "Prefix": ""})

    # Act and Assert
    with pytest.raises(RuntimeError, match="incomplete multipart upload"):
        await storage.delete("org-bucket")


@pytest.mark.parametrize("missing_field", ["Key", "VersionId"])
async def test_delete_rejects_incomplete_markers(s3: tuple[S3, AioStubber], missing_field: str) -> None:
    """Never delete a bucket after silently dropping an unidentified marker."""
    # Arrange
    storage, stubber = s3
    marker = {"Key": "file", "VersionId": "marker-1"}
    del marker[missing_field]
    stubber.add_response("list_multipart_uploads", {}, {"Bucket": "org-bucket", "Prefix": ""})
    stubber.add_response("list_object_versions", {"DeleteMarkers": [marker]}, {"Bucket": "org-bucket", "Prefix": ""})

    # Act and Assert
    with pytest.raises(RuntimeError, match="incomplete object version"):
        await storage.delete("org-bucket")


async def test_delete_prefix_cleans_uploads_versions_and_markers_across_listing_pages(s3: tuple[S3, AioStubber]) -> None:
    """Follow both cleanup cursors and remove entries found on continuation pages."""
    # Arrange
    storage, stubber = s3
    first_version = {"Key": "solutions/abc/first", "VersionId": "version-1"}
    second_version = {"Key": "solutions/abc/second", "VersionId": "version-2"}
    marker = {"Key": "solutions/abc/third-deleted", "VersionId": "marker-1"}
    stubber.add_response(
        "list_multipart_uploads",
        {
            "IsTruncated": True,
            "NextKeyMarker": "solutions/abc/first-upload",
            "NextUploadIdMarker": "upload-1",
            "Uploads": [{"Key": "solutions/abc/first-upload", "UploadId": "upload-1"}],
        },
        {"Bucket": "org-bucket", "Prefix": "solutions/abc/"},
    )
    stubber.add_response(
        "abort_multipart_upload",
        {},
        {"Bucket": "org-bucket", "Key": "solutions/abc/first-upload", "UploadId": "upload-1"},
    )
    stubber.add_response(
        "list_multipart_uploads",
        {"IsTruncated": False, "Uploads": [{"Key": "solutions/abc/second-upload", "UploadId": "upload-2"}]},
        {"Bucket": "org-bucket", "Prefix": "solutions/abc/", "KeyMarker": "solutions/abc/first-upload", "UploadIdMarker": "upload-1"},
    )
    stubber.add_response(
        "abort_multipart_upload",
        {},
        {"Bucket": "org-bucket", "Key": "solutions/abc/second-upload", "UploadId": "upload-2"},
    )
    stubber.add_response(
        "list_object_versions",
        {"IsTruncated": True, "NextKeyMarker": "solutions/abc/first", "NextVersionIdMarker": "version-1", "Versions": [first_version]},
        {"Bucket": "org-bucket", "Prefix": "solutions/abc/"},
    )
    stubber.add_response("delete_objects", {}, {"Bucket": "org-bucket", "Delete": {"Objects": [first_version], "Quiet": True}})
    stubber.add_response(
        "list_object_versions",
        {"IsTruncated": False, "Versions": [second_version], "DeleteMarkers": [marker]},
        {"Bucket": "org-bucket", "Prefix": "solutions/abc/", "KeyMarker": "solutions/abc/first", "VersionIdMarker": "version-1"},
    )
    stubber.add_response("delete_objects", {}, {"Bucket": "org-bucket", "Delete": {"Objects": [second_version, marker], "Quiet": True}})

    # Act
    await storage.delete_prefix("org-bucket", "solutions/abc/")


async def test_usage_sums_all_listing_pages(s3: tuple[S3, AioStubber]) -> None:
    """Measure current object bytes across every listing page."""
    # Arrange
    storage, stubber = s3
    expected_bytes = 35
    stubber.add_response(
        "list_objects_v2",
        {"Contents": [{"Size": 10}, {"Size": 20}], "IsTruncated": True, "NextContinuationToken": "next-page"},
        {"Bucket": "org-bucket"},
    )
    stubber.add_response(
        "list_objects_v2",
        {"Contents": [{"Size": 5}], "IsTruncated": False},
        {"Bucket": "org-bucket", "ContinuationToken": "next-page"},
    )

    # Act
    total = await storage.usage("org-bucket")

    # Assert
    assert total == expected_bytes
