# Skill samples

Fixtures for the Skills page **Import** flow.

- `api-versioning-policy/` — a skill in the common `SKILL.md` + `scripts/` layout.
  `api-versioning-policy.zip` is the same folder zipped: upload it on the Skills
  page → **Add skill** → **Import**, then link it to the API Contract Reviewer.

The preview must list `scripts/install.sh` under **ignored files**: an import only
ever extracts the markdown core. Executable parts are never decompressed, stored,
or run. Rebuild the zip after editing the folder (from this directory):

```sh
rm -f api-versioning-policy.zip && zip -rX api-versioning-policy.zip api-versioning-policy
```

Trust note: an imported skill is somebody else's instructions placed in your
agent's prompt. Read the preview before you save it.
