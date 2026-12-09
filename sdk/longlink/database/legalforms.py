from enum import StrEnum


class LegalForm(StrEnum):
    """Official Swiss legal forms from FSO I14Y version 1.2.0."""

    SOLE_PROPRIETORSHIP = "0101"
    GENERAL_PARTNERSHIP = "0103"
    LIMITED_PARTNERSHIP = "0104"
    CORPORATION_WITH_UNLIMITED_PARTNERS = "0105"
    CORPORATION = "0106"
    LIMITED_LIABILITY_COMPANY = "0107"
    COOPERATIVE = "0108"
    ASSOCIATION = "0109"
    FOUNDATION = "0110"
    FOREIGN_COMPANY_BRANCH = "0111"
    SPECIAL_LEGAL_FORM = "0113"
    COLLECTIVE_INVESTMENT_PARTNERSHIP = "0114"
    VARIABLE_CAPITAL_INVESTMENT_PARTNERSHIP = "0115"
    FIXED_CAPITAL_INVESTMENT_PARTNERSHIP = "0116"
    PUBLIC_LAW_INSTITUTION = "0117"
    NON_COMMERCIAL_POWER_OF_ATTORNEY = "0118"
    COMMUNITY_OF_PROPERTY_REPRESENTATIVE = "0119"
    BRANCH = "0151"
    CONFEDERATION_ADMINISTRATIVE_UNIT = "0220"
    CANTON_ADMINISTRATIVE_UNIT = "0221"
    DISTRICT_ADMINISTRATIVE_UNIT = "0222"
    COMMUNE_ADMINISTRATIVE_UNIT = "0223"
    OTHER_PUBLIC_LAW_ADMINISTRATIVE_UNIT = "0224"
    CONFEDERATION_PUBLIC_LAW_INSTITUTION = "0230"
    CANTON_PUBLIC_LAW_INSTITUTION = "0231"
    DISTRICT_PUBLIC_LAW_INSTITUTION = "0232"
    COMMUNE_PUBLIC_LAW_INSTITUTION = "0233"
    OTHER_PUBLIC_LAW_INSTITUTION = "0234"
    SIMPLE_PARTNERSHIP = "0302"
    FOREIGN_COMPANY_ESTABLISHMENT_OR_REPRESENTATION = "0312"
    FOREIGN_PUBLIC_COMPANY = "0327"
    FOREIGN_PUBLIC_ADMINISTRATION = "0328"
    INTERNATIONAL_ORGANISATION = "0329"
    OTHER_COOPERATIVE = "0355"
    TRUST = "0361"
    FUND = "0362"
    FOREIGN_COMPANY = "0441"
    UNDEFINED_OR_UNKNOWN = "0571"

    @property
    def label(self) -> str:
        """Official English label with its original wording."""
        return LEGAL_FORM_LABELS[self]


# Official English labels: https://ld.admin.ch/i14y/concept/legalForm/level_2/version/1.2.0
LEGAL_FORM_LABELS: dict[LegalForm, str] = {
    LegalForm.FUND: "Fund",
    LegalForm.TRUST: "Trust",
    LegalForm.BRANCH: "Branch",
    LegalForm.FOUNDATION: "Foundation",
    LegalForm.COOPERATIVE: "Cooperative",
    LegalForm.ASSOCIATION: "Association",
    LegalForm.CORPORATION: "Corporation (Ltd)",
    LegalForm.FOREIGN_COMPANY: "Foreign company",
    LegalForm.OTHER_COOPERATIVE: "Other cooperative",
    LegalForm.SPECIAL_LEGAL_FORM: "Special legal form",
    LegalForm.SIMPLE_PARTNERSHIP: "Simple partnership",
    LegalForm.SOLE_PROPRIETORSHIP: "Sole proprietorship",
    LegalForm.GENERAL_PARTNERSHIP: "General partnership (GP)",
    LegalForm.LIMITED_PARTNERSHIP: "Limited partnership (LP)",
    LegalForm.PUBLIC_LAW_INSTITUTION: "Public-law institution",
    LegalForm.FOREIGN_PUBLIC_COMPANY: "Foreign public company",
    LegalForm.FOREIGN_COMPANY_BRANCH: "Branch of a foreign company",
    LegalForm.UNDEFINED_OR_UNKNOWN: "Legal form undefined or unknown",
    LegalForm.INTERNATIONAL_ORGANISATION: "International organisation",
    LegalForm.LIMITED_LIABILITY_COMPANY: "Limited liability company (LLC)",
    LegalForm.OTHER_PUBLIC_LAW_INSTITUTION: "Other public-law institution",
    LegalForm.FOREIGN_PUBLIC_ADMINISTRATION: "Foreign public administration",
    LegalForm.CANTON_ADMINISTRATIVE_UNIT: "Administrative unit of the canton",
    LegalForm.COMMUNE_ADMINISTRATIVE_UNIT: "Administrative unit of the commune",
    LegalForm.DISTRICT_ADMINISTRATIVE_UNIT: "Administrative unit of the district",
    LegalForm.NON_COMMERCIAL_POWER_OF_ATTORNEY: "Non-commercial power of attorney",
    LegalForm.CANTON_PUBLIC_LAW_INSTITUTION: "Public-law institution of the canton",
    LegalForm.COMMUNE_PUBLIC_LAW_INSTITUTION: "Public-law institution of the commune",
    LegalForm.DISTRICT_PUBLIC_LAW_INSTITUTION: "Public-law institution of the district",
    LegalForm.OTHER_PUBLIC_LAW_ADMINISTRATIVE_UNIT: "Other public-law administrative unit",
    LegalForm.CONFEDERATION_ADMINISTRATIVE_UNIT: "Administrative unit of the Confederation",
    LegalForm.CORPORATION_WITH_UNLIMITED_PARTNERS: "Corporation with unlimited partners (CUP)",
    LegalForm.COMMUNITY_OF_PROPERTY_REPRESENTATIVE: "Representative of the community of property",
    LegalForm.CONFEDERATION_PUBLIC_LAW_INSTITUTION: "Public-law institution of the Confederation",
    LegalForm.COLLECTIVE_INVESTMENT_PARTNERSHIP: "Limited Partnership for collective investment schemes (LPCI)",
    LegalForm.FOREIGN_COMPANY_ESTABLISHMENT_OR_REPRESENTATION: "Permanent establishment or swiss representation of a foreign company",
    LegalForm.FIXED_CAPITAL_INVESTMENT_PARTNERSHIP: "Limited Partnership for collective investment schemes with a fixed capital (SICAF)",
    LegalForm.VARIABLE_CAPITAL_INVESTMENT_PARTNERSHIP: (
        "Limited Partnership for collective investment schemes with a variable capital (SICAV)"
    ),
}
