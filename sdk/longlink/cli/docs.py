import re
import sys
import operator
from typing import Self, Literal
from pydantic import Field, BaseModel, JsonValue, ValidationError, model_validator
from rapidfuzz import fuzz
from longlink.cli import errors
from collections.abc import Sequence
from longlink.constants import ROOT

MIN_PREFIX_LENGTH = 3
MIN_PHRASE_WORDS = 2
MIN_FUZZY_QUERY_LENGTH = 4
PREFIX_MATCH_WEIGHT = 70
MIN_FUZZY_SIMILARITY = 80
MIN_SEARCH_RELEVANCE = 15
MIN_PATTERN_RELEVANCE = 70


class Property(BaseModel):
    """A supported View component property."""

    # Public property contract.
    name: str
    type: str
    default: JsonValue = None
    description: str = ""


class Member(BaseModel):
    """A callable in a documented runtime collection."""

    # Runtime member contract.
    name: str
    description: str


class Component(BaseModel):
    """Generated documentation for a public View API."""

    # Identity and authored guidance.
    name: str
    source: Literal["shadcn", "reui", "mapcn", "custom", "recharts", "react-hook-form"]
    category: str
    guidance: str = ""
    keywords: list[str] = Field(default_factory=list)
    introduction: str

    # Component provenance.
    reference: str = ""
    justification: str = ""

    # Supported API surface.
    members: list[Member] = Field(default_factory=list)
    properties: list[Property] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_provenance(self) -> Self:
        """Require native references and explicit reasons for custom behavior.

        Returns
        -------
        Self
            Component with validated provenance.

        Raises
        ------
        ValueError
            A custom justification or native upstream reference is missing.

        """
        # Reject undocumented ownership instead of publishing misleading component guidance.
        if self.source == "custom" and not self.justification.strip():
            msg = f"Custom component {self.name} needs a justification."
            raise ValueError(msg)
        if self.source != "custom" and not self.reference.strip():
            msg = f"Native component {self.name} needs an upstream reference."
            raise ValueError(msg)
        return self


class Pattern(BaseModel):
    """An authored implementation outline, not a JSX template."""

    # Intent and recommended APIs.
    name: str
    steps: list[str]
    keywords: list[str]
    components: list[str]
    description: str


class Catalog(BaseModel):
    """Generated APIs, category overviews, and supported interface patterns."""

    # Navigation and task guidance.
    groups: dict[str, str]
    patterns: list[Pattern]
    components: list[Component]

    @model_validator(mode="after")
    def validate_references(self) -> Self:
        """Require unambiguous components and complete catalog references.

        Returns
        -------
        Self
            Catalog with unique names and resolved references.

        Raises
        ------
        ValueError
            Component names collide or a category or pattern reference is unknown.

        """
        names = {component.name for component in self.components}
        if len({name.casefold() for name in names}) != len(self.components):
            msg = "Component names must be unique case-insensitively"
            raise ValueError(msg)
        for component in self.components:
            if component.category not in self.groups:
                msg = f"Component {component.name} references unknown group: {component.category}"
                raise ValueError(msg)
        for pattern in self.patterns:
            for name in pattern.components:
                if name not in names:
                    msg = f"Pattern {pattern.name} references unknown component: {name}"
                    raise ValueError(msg)
        return self


def catalog() -> Catalog:
    """Read and validate the packaged catalog shared with the website.

    Returns
    -------
    Catalog
        Validated packaged API documentation.

    Raises
    ------
    errors.Error
        The catalog cannot be read or fails schema validation.

    """
    # Validate generated documentation at the file boundary.
    try:
        source = (ROOT / ".static" / "jsx" / "components.json").read_text(encoding="utf-8")
        return Catalog.model_validate_json(source)
    except (OSError, ValidationError) as error:
        msg = f"Unable to load documentation catalog: {error}"
        raise errors.Error(msg) from error


def _term_weight(term: str, words: Sequence[str], prose: set[str]) -> int:
    """Rank exact, prefix, and prose matches for one search term.

    Returns
    -------
    int
        The term's relevance weight, or zero for no match.

    """
    if term in words:
        return 100
    if len(term) >= MIN_PREFIX_LENGTH and any(word.startswith(term) for word in words):
        return PREFIX_MATCH_WEIGHT
    if term in prose:
        return 20
    return 0


def score(query: str, name: str, keywords: list[str], description: str) -> float:
    """Rank a normalized query by explicit intent, with typo tolerance only for short lookups.

    Returns
    -------
    float
        Relevance score, with exact names and explicit phrases ranked above fuzzy matches.

    """
    # Normalize CamelCase names and punctuation into searchable words.
    name = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", name).casefold()
    names = [name, name.replace(" ", "")]
    phrases = [keyword.casefold() for keyword in keywords]
    if query in names:
        return 1000
    if query in phrases:
        return 900

    # Prefer full multiword phrases to individual term matches.
    if any(len(phrase.split()) >= MIN_PHRASE_WORDS and f" {phrase} " in f" {query} " for phrase in [*names, *phrases]):
        return 600

    # Reward multi-word coverage without letting incidental prose outrank intent.
    terms = query.split()
    words = " ".join([*names, *phrases]).split()
    prose = set(re.findall(r"\w+", description.casefold()))
    weights = [_term_weight(term, words, prose) for term in terms]

    # Reward queries whose every term matches a name or keyword.
    relevance = sum(weights) / len(terms)
    if all(weight >= PREFIX_MATCH_WEIGHT for weight in weights):
        relevance += 200

    # Keep fuzzy fallback below explicit matches and out of sentence/prose matching.
    if len(terms) == 1 and len(query) >= MIN_FUZZY_QUERY_LENGTH:
        similarity = max((fuzz.ratio(query, word) for word in words), default=0)
        if similarity >= MIN_FUZZY_SIMILARITY:
            relevance = max(relevance, similarity / 2)
    return relevance


def parse_query(query: str) -> tuple[str, str]:
    """Validate a CLI query and retain display text alongside normalized search terms.

    Returns
    -------
    tuple[str, str]
        Trimmed display query and normalized searchable terms.

    Raises
    ------
    errors.Error
        The query contains no searchable terms.

    """
    # Require at least one searchable term before ranking.
    query = query.strip()
    normalized_query = " ".join(re.findall(r"\w+", query.casefold()))
    if not normalized_query:
        msg = "Provide a non-empty query, or run `longlink docs` to browse groups."
        raise errors.Error(msg)
    return query, normalized_query


def search(query: str, components: Sequence[Component]) -> list[Component]:
    """Return the best documented API matches for a validated query.

    Returns
    -------
    list[Component]
        At most six relevant components ordered by score, then name.

    """
    # Include callable names as explicit search signals for runtime collections.
    ranked = []
    for component in components:
        keywords = [*component.keywords, *(member.name.split("(")[0] for member in component.members)]
        description = " ".join([component.introduction, component.guidance, *(member.description for member in component.members)])
        relevance = score(query, component.name, keywords, description)
        if relevance >= MIN_SEARCH_RELEVANCE:
            ranked.append((relevance, component))

    # Resolve equal relevance deterministically before limiting suggestions.
    ranked.sort(key=lambda match: (-match[0], match[1].name))
    return [component for _, component in ranked[:6]]


def render_matches(components: Sequence[Component]) -> None:
    """Print concise API matches and exact follow-up commands."""
    # Keep detailed property documentation out of discovery output.
    for component in components:
        sys.stdout.write(f"\n{component.name} [{component.category}]\n")
        if component.introduction:
            sys.stdout.write(f"{component.introduction}\n")
        sys.stdout.write(f"  longlink docs component {component.name}\n")


def docs_command() -> None:
    """Show the View-authoring playbook and available groups."""
    # Render the playbook when no documentation subcommand was requested.
    documentation = catalog()
    sys.stdout.write(
        "LongLink JSX View components\n"
        "Export one default React component from each .jsx file; no package imports or frontend build is required.\n"
        "Use React state and controlled callbacks; express queries and ordered actions in ordinary JavaScript.\n"
        "Source runs in an opaque-origin sandbox. Requests target the current Solution; external navigation requires user activation.\n"
        "Keep business rules, validation, and authorization on the Solution server.\n"
        '\n1. Discover APIs: longlink docs search "<query>"\n'
        '2. Plan an interface: longlink docs build "<idea>"\n'
        "3. Inspect supported props: longlink docs component <name>\n"
        "\nGroups\n",
    )

    # List documented categories without dumping their complete API surfaces.
    for category in sorted({component.category for component in documentation.components}):
        sys.stdout.write(f"- {category}: {documentation.groups[category]}\n  longlink docs group {category}\n")


def component_command(name: str, /) -> None:
    """Show an API's introduction, props, defaults, and runtime members.

    Parameters
    ----------
    name
        Public component or runtime collection name.

    Raises
    ------
    errors.Error
        No component matches the supplied name.

    """
    # Resolve the public entry case-insensitively before rendering its contract.
    component = next((component for component in catalog().components if component.name.casefold() == name.strip().casefold()), None)
    if component is None:
        msg = f'Unknown component: {name}. Run `longlink docs search "{name}"` to find available APIs.'
        raise errors.Error(msg)
    sys.stdout.write(f"{component.name} [{component.category}]\n")
    if component.introduction:
        sys.stdout.write(f"{component.introduction}\n")

    # Keep usage guidance separate from the component introduction.
    if component.guidance:
        sys.stdout.write(f"\nUsage: {component.guidance}\n")

    # Preserve generated defaults and grouped property names in the detail output.
    for member in component.members:
        sys.stdout.write(f"\n- {member.name}:\n  {member.description}\n")
    for prop in component.properties:
        sys.stdout.write(f"\n- {prop.name} ({prop.type}):\n  {prop.description}\n")
        if "default" in prop.model_fields_set:
            sys.stdout.write(f"  Default: {prop.default!r}\n")

    # Distinguish a prop-free component from missing documentation.
    if not component.members and not component.properties:
        sys.stdout.write("No props.\n")


def group_command(name: str, /) -> None:
    """Show a category overview and its available APIs.

    Parameters
    ----------
    name
        Category name, such as Form or Layouts.

    Raises
    ------
    errors.Error
        No category matches the supplied name.

    """
    # Keep the category lookup and existence check together at the CLI boundary.
    documentation = catalog()
    categories = sorted({component.category for component in documentation.components})
    category = next((category for category in categories if category.casefold() == name.strip().casefold()), None)
    if category is None:
        msg = f"Unknown group: {name}. Available groups: {', '.join(categories)}."
        raise errors.Error(msg)
    sys.stdout.write(f"{category}\n{documentation.groups[category]}\n")
    render_matches([component for component in documentation.components if component.category == category])


def search_command(query: str, /) -> None:
    """Find relevant View APIs using keywords and typo-tolerant name matching.

    Parameters
    ----------
    query
        Words describing the API you need.

    """
    # Validate input before searching the shared catalog.
    query, normalized_query = parse_query(query)
    matches = search(normalized_query, catalog().components)
    sys.stdout.write(f'Search results for "{query}"\n')
    if not matches:
        sys.stdout.write("No matches. Try other words, or run `longlink docs` to browse groups.\n")
        return
    render_matches(matches)


def build_command(query: str, /) -> None:
    """Recommend APIs and an authored approach without generating code or templates.

    Parameters
    ----------
    query
        Interface idea, such as an approval queue.

    """
    # Reuse API search and rank authored patterns by explicit intent only.
    query, normalized_query = parse_query(query)
    documentation = catalog()
    best = max(
        ((score(normalized_query, pattern.name, pattern.keywords, ""), pattern) for pattern in documentation.patterns),
        key=operator.itemgetter(0),
        default=None,
    )
    pattern = best[1] if best is not None and best[0] >= MIN_PATTERN_RELEVANCE else None
    sys.stdout.write(f'Build guidance for "{query}"\n')

    # Use only verified pattern references; unknown ideas get search results, not invented guidance.
    if pattern is not None:
        sys.stdout.write(f"\nApproach: {pattern.name}\n{pattern.description}\n")
        for index, step in enumerate(pattern.steps, start=1):
            sys.stdout.write(f"{index}. {step}\n")
        matches = [next(component for component in documentation.components if component.name == name) for name in pattern.components]
    else:
        # Search results are useful even when no curated workflow matches.
        sys.stdout.write(
            "\nNo specific workflow guidance matches this idea. These are documentation matches, not a complete implementation plan.\n",
        )
        matches = search(normalized_query, documentation.components)
    sys.stdout.write("\nRelevant APIs\n")
    if matches:
        render_matches(matches)
    else:
        sys.stdout.write("No matches. Run `longlink docs` to browse groups.\n")
    sys.stdout.write("\nUse only documented View APIs; enforce business rules and authorization on the Solution server.\n")
