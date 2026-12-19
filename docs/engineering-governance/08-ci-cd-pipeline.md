# ci cd pipeline

Engineering checks proposes Release source and Project validation. It runs on pull_request with read-only contents, no persisted checkout credentials and no deployment secrets. Validate same-repository qa origin for production and ticket names for QA. Check npm ci, types, mobile tests and identity or web build and focused backend tests. Use isolated databases only for future CI integration tests.

Run a successful and failing disposable PR before enforcing checks. A PR can propose workflow edits. Protect .github and use independently controlled required workflows when supported. Restrict secrets to protected deployment environments. Never use pull_request_target to execute contributor code.
