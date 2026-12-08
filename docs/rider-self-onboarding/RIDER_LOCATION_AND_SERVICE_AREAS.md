# Rider location and service areas

`GET /api/business-operations/application/service-areas?kind=rider` requires a valid Rider application session and returns active configured areas with PIN codes. The applicant chooses one or more PIN codes. Current position is optional and only sorts configured areas in the browser. The onboarding flow does not persist GPS or request background access. Saving and activating independently check active PIN codes. Activation copies verified coverage to the existing Hybrid Rider coverage field. Operational location, online availability and offer eligibility continue through the Rider app and dispatch APIs.

The self-service pilot accepts Bicycle and Motorbike. Assisted walking remains available under the existing Admin pathway. Public walking needs an authoritative mode-specific service area policy.
