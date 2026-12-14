## 1. lithium.stream
- [x] 1.1 `keepReport` and the issue's reference line; tests in `apps/site/tests/feedback.test.ts`
- [x] 1.2 `GET /api/reports/{ref}` with the secret; tests in `apps/site/tests/reports.test.ts`
- [x] 1.3 Privacy policy; the website dialog's notice (e2e `apps/site/tests/e2e/feedback.mjs`)

## 2. Apps
- [x] 2.1 Web notice (e2e `apps/web/tests/e2e/feedback.mjs`)
- [x] 2.2 Apple TV notice

## 3. Owner
- [ ] 3.1 Create the KV namespace, bind it as `REPORTS` and set `REPORTS_TOKEN` on the Pages project; give the agent `LITHIUM_REPORTS_TOKEN`
- [ ] 3.2 Deploy lithium.stream
