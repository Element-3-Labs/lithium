## 1. Server

- [x] 1.1 `Admin` guard and `ADMINS_ONLY` refusal in `auth.rs`; `require_admin` refuses with the same detail
- [x] 1.2 Handlers whose first statement was the admin check take `Admin` (151)
- [x] 1.3 `ADMIN_ONLY` in `api/mod.rs`, marked `x-admin: true` with `x-scope`
- [x] 1.4 Test `api::x_admin_marks_exactly_the_operations_refused_to_non_admins`

## 2. Website

- [x] 2.1 `features()` reads `x-admin`; the source scan (`adminOperations`, `readServerSources`) is gone
- [x] 2.2 e2e: `apps/site/tests/e2e/api-docs.mjs` (Admins only chips on feature pages)
