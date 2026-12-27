# Piece of Cake source files

Start every hand-written source file with a brief comment explaining its purpose in this project. Apply this to application code, styles, markup, server code, build and deployment scripts, tests and helpers. Keep the comment current when the file's responsibilities change.

Use the language's comment syntax. Keep any required opening line first, such as a shebang, a PHP opening tag or an HTML doctype. Place the purpose comment immediately afterwards.

Leave generated files, build output, installed dependencies and third-party assets untouched. For formats that prohibit comments, such as JSON and web manifests, describe their purpose in the surrounding documentation.

The source header test runs with `npm test`. Extend it when introducing a new source format or a generated directory.

## Deployments

Whenever the user asks to deploy the site, also commit the project changes and push them to `origin/main` on GitHub as part of the same request.

1. Review the changes, including new files. Keep credentials, private user data, backups, generated output and unrelated work out of the public repository. Keep the production domain and hosting provider private. Use example domains in documentation and tests.
2. Commit the changes intended for this release with a descriptive message. If there are no new changes, use the existing commit and push any pending commits.
3. Verify that GitHub's `main` branch points to the commit being deployed. Run `npm.cmd run deploy` from that revision with no uncommitted changes affecting the build.
4. Confirm the deployment's final `Verified` result and report the live release ID and GitHub commit. If either the push or deployment fails, say which step failed and what remains outstanding.
