from uuid import UUID
from typing import Literal
from datetime import datetime
from pydantic import Field, BaseModel, ConfigDict
from src.models.roles import OrganizationRoles
from src.models.types import Email
from src.models.resources import OrganizationIdentity

ThemeMode = Literal["system", "light", "dark"]


class EditorPreferences(BaseModel):
    """Portable user overrides. Explicit null resets one setting to its default."""

    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)

    # Text editor
    tab_size: int | None = Field(None, alias="editor.tabSize", ge=1, le=64)
    font_size: float | None = Field(None, alias="editor.fontSize", ge=6, le=100)
    font_family: str | None = Field(None, alias="editor.fontFamily", max_length=512)
    line_height: float | None = Field(None, alias="editor.lineHeight", ge=0, le=150)
    minimap: bool | None = Field(None, alias="editor.minimap.enabled")
    insert_spaces: bool | None = Field(None, alias="editor.insertSpaces")
    format_on_save: bool | None = Field(None, alias="editor.formatOnSave")
    format_on_type: bool | None = Field(None, alias="editor.formatOnType")
    format_on_paste: bool | None = Field(None, alias="editor.formatOnPaste")
    mouse_wheel_zoom: bool | None = Field(None, alias="editor.mouseWheelZoom")
    detect_indentation: bool | None = Field(None, alias="editor.detectIndentation")
    word_wrap: Literal["off", "on", "wordWrapColumn", "bounded"] | None = Field(None, alias="editor.wordWrap")
    line_numbers: Literal["off", "on", "relative", "interval"] | None = Field(None, alias="editor.lineNumbers")
    render_whitespace: Literal["none", "boundary", "selection", "trailing", "all"] | None = Field(None, alias="editor.renderWhitespace")

    # Files
    trim_spaces: bool | None = Field(None, alias="files.trimTrailingWhitespace")
    final_newline: bool | None = Field(None, alias="files.insertFinalNewline")
    save_delay: int | None = Field(None, alias="files.autoSaveDelay", ge=0, le=86400000)
    auto_save: Literal["off", "afterDelay", "onFocusChange", "onWindowChange"] | None = Field(None, alias="files.autoSave")

    # Appearance
    zoom: float | None = Field(None, alias="window.zoomLevel", ge=-8, le=8)
    theme: str | None = Field(None, alias="workbench.colorTheme", max_length=256)
    icons: str | None = Field(None, alias="workbench.iconTheme", max_length=256)
    breadcrumbs: bool | None = Field(None, alias="breadcrumbs.enabled")
    status_bar: bool | None = Field(None, alias="workbench.statusBar.visible")
    terminal_size: int | None = Field(None, alias="terminal.integrated.fontSize", ge=6, le=100)
    sidebar: Literal["left", "right"] | None = Field(None, alias="workbench.sideBar.location")


class UserUpdate(BaseModel):
    """Payload to update mutable user profile fields."""

    # Metadata
    name: str | None = Field(default=None, min_length=1, max_length=255)
    avatar: str | None = Field(default=None, max_length=2048)

    # Appearance
    theme: ThemeMode | None = None
    preferences: EditorPreferences | None = None


class UserIdentity(BaseModel):
    """Represent a user identity in nested API responses."""

    model_config = ConfigDict(from_attributes=True)

    # Identifier
    id: UUID

    # Metadata
    name: str
    email: Email
    avatar: str


class UserOrganizationMembership(BaseModel):
    """Represent one current-user Organization membership."""

    model_config = ConfigDict(from_attributes=True)

    # Relationships
    organization: OrganizationIdentity

    # Access
    role: OrganizationRoles


class UserOrganizationInvitation(UserOrganizationMembership):
    """Represent one pending Organization invitation for the current user."""

    # Identifier
    id: UUID


class UserSummary(UserIdentity):
    """Represent a compact user object in nested responses."""

    # State
    administrator: bool


class CurrentUser(UserSummary):
    """Include personal preferences only in the account's own profile."""

    # Appearance
    theme: ThemeMode
    preferences: dict[str, bool | float | str] = Field(default_factory=dict)


class AdminUserSummary(UserSummary):
    """Represent a user with its creation time for platform administrators."""

    # Timestamps
    created_at: datetime
