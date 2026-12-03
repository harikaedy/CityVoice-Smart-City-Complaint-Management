"""Fixed civic taxonomy: category -> owning department.

The AI only picks a category; the department is always derived from this map
so routing stays consistent and demo-safe. Mirrored by
`frontend/src/api/constants.js` (CATEGORIES).
"""

CATEGORIES: dict[str, str] = {
    "Water Supply": "Water Board",
    "Roads & Potholes": "Roads & Highways Department",
    "Electricity": "Electricity Board",
    "Sanitation & Waste": "Public Health Department",
    "Street Lighting": "Municipal Lighting Department",
    "Drainage & Sewage": "Public Health Department",
    "Public Health": "Public Health Department",
    "Parks & Public Spaces": "Parks Department",
    "Noise & Nuisance": "Enforcement Department",
    "General": "General Administration",
}

DEFAULT_CATEGORY = "General"


def department_for(category: str) -> str:
    """Department owning `category`; unknown categories route to General."""
    return CATEGORIES.get(category, CATEGORIES[DEFAULT_CATEGORY])
