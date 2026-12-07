# Tasks

## 1. Server

- [ ] 1.1 Migration dropping `users_one_owner`. Verify: a test inserts two owners.
- [ ] 1.2 `api/users.rs`: one permission rule for create, update and delete (owner/admin table in design.md); owners may set role `owner`; admins get `403` on owners and on role `owner`; an admin can't change their own role. Verify with integration tests in `tests/it/` for each row of the table.
- [ ] 1.3 Last-owner rule: update and delete in a write transaction, refusing a change that leaves no owner (`400`). Verify: the only owner can't step down or be deleted; one of two owners can; two concurrent demotions leave one owner.
- [ ] 1.4 Update the `user-management` wording in the API docs (utoipa descriptions) and regenerate `packages/api-client`.

## 2. Web

- [ ] 2.1 `UserDialog`: role choice from the caller's role (Owner / Manage / Watch for owners, including on their own account and other owners; Manage / Watch for admins). Verify with a vitest of the choices helper.
- [ ] 2.2 Users page: no Edit on owners for admins; where Remove is missing, "You" or "The only owner" in muted text. Verify with the users e2e script in Chrome.

## 3. Wrap up

- [ ] 3.1 The full pre-commit checks, `/impeccable audit` on the users page, and a check on the 8730 server: the owner makes Olivier an owner.
