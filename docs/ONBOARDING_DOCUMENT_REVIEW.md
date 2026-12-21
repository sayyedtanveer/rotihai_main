# Reviewing Partner and Rider applications

1. Open the application under Partner Onboarding or Rider Onboarding. Start review after the applicant submits.
2. Open the submitted section. Choose **Preview document** for a cleared attachment. Check the document and its revision. You can close the preview once the document fingerprint is ready. For a section without an attachment, choose **Review latest details**.
3. Confirm the source you used and choose **Verify**. For bank evidence, independently match the beneficiary, account number and IFSC. For a mismatch, select the appropriate outcome and explain the problem.
4. A separate authorized Admin opens the final step, checks the application and chooses **Approve application** and **Confirm decision**. Activation remains a separate authorized action.

### What is recorded

The browser calculates SHA-256 from the cleared bytes. The server compares it to the stored digest for that application, requirement and revision. A changed document requires another preview. Sections without a document use a fingerprint of the encrypted submission. Approval and activation each use a distinct reference including the current application revision, approval state, evidence, reviews and accepted agreement.

The fingerprint identifies the reviewed record. It does not verify the authenticity of a licence, ownership of a bank account or the truth of a declaration. The reviewer still checks those facts. A quarantine scan, a separate external review reference or a suspension may require its own supporting record.

Existing documents and prior decisions are unchanged. No database migration is needed. If a rollout is reverted, restore the matching frontend and backend together. Earlier clients use the existing manual reference contract.
