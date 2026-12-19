# rollback and recovery

Before any setting change capture previous effective rules, branch tips and deployment targets. If a new check blocks valid work, pause merges, repair its configuration in review and revalidate. For application regressions revert the offending change through an approved PR. Retain all branches. Never reset shared history. Coordinate data recovery separately with the database owner and a tested restoration plan. Verify the resulting SHA, readiness, CORS, auth and provider isolation and attach evidence to the incident.
