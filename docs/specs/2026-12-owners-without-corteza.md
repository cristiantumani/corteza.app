# Action items owned by people without Corteza

**Status:** built (Dec 28, 2026) · **Owner:** Cristian · **Linear:** COR-62 · **Roadmap:** B2 (owner resolution)

## Problem

A person could only assign an action item by hand to a workspace member. Owners heard in a meeting
who aren't members were kept by name, but nobody could add one by hand: an agency, a supplier, a
colleague who doesn't use Corteza yet. And under Everyone there was no way to see one person's items.

## Behavior

1. **"Someone without Corteza"** in every owner picker (Actions → Edit, Log manually → Action item,
   a decision's action items): a name field and **Add**. The name shows as a grey chip next to the
   members; × removes it.
   - A name that matches a member exactly picks the member; any other name is kept as typed.
   - Trimmed, at most 80 characters, no repeats (accents and case ignored), at most 10 owners.
   - A name gives nobody access, emails nobody and never becomes a member: `owner_ids` stays the
     members only (`ownerIdsFor`). Visibility still follows spaces.
2. **Person filter under Everyone** (`/actions`): "All people", every owner of the loaded items
   (people without Corteza marked "no Corteza"), and "No owner". It filters the loaded list in the
   browser.

## API

- `POST /api/action-items` takes `owner_names` (people without Corteza) next to `owner_user_ids`.
- `PATCH /api/action-items/:itemId` takes `new_owner_names` next to `owner_ids` and `keep_owner_names`.
- Both go through `withNameOnlyOwners` in `src/core/actions/action-service.js`.

## Not in this version

- Emailing people without Corteza, or inviting them.
- Linking a name to a member once that person joins (the owner can swap it by hand).
