# qa environment

QA frontend https://rotihai-qa-frontend.onrender.com and API https://rotihai-main-uzjl.onrender.com. Confirm both revision IDs and /api/ready mode qa-api after approved merges. Shipped QA code checks RENDER or the presence of ROTIHAI_HOSTED_QA, then validates hosted QA policy. ROTIHAI_ENV alone cannot select this mode.

Render backend branches were verified separately as qa and main. Verify database project references through provider metadata and distinct JWT secret versions in a secure console before acceptance. Keep live payment, SMS and WhatsApp off. Never copy production keys. Use synthetic accounts only. Preserve QA-specific environment and release exclusions.
