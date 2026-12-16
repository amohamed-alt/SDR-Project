# SDR image handoff

Hostinger's [Docker Manager API](https://github.com/hostinger/api-python-sdk/blob/main/docs/VPSDockerManagerApi.md#create_new_project_v1) accepts prebuilt images. An action acknowledgement alone cannot confirm an upgrade.

## Checks before a release

1. A pull request touching packaging builds both images from the checked-out Git revision. Only the app's tracked build inputs and the five cache inputs enter the two build contexts. The smoke runs offline without host ports, production credentials or persistent volumes. The pull request has no registry push step.
2. The existing production workflow accepts successful same-repository main push CI or an explicit main dispatch. It builds the tested revision with a separate runner and grants package write access only to the image job. Docker login uses its short-lived workflow token after the tests. The Maqsam worker uses the same application image as the dashboard.
3. The two release tags are `web-<commit>` and `cache-<commit>` on `ghcr.io/amohamed-alt/sdr-project`. Anonymous pull access must be available for Hostinger. GitHub creates new [registry packages as private](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry). The workflow never changes package visibility. If a fresh runner cannot pull both exact digests, the deployment stops before calling Hostinger. Keep any private input outside these image contexts.
4. A clean runner checks both image configuration IDs and revision labels. It rechecks current main, pins both registry digests in the single Compose configuration, validates the byte limit and runs the existing Hostinger deployment. The four persistent volumes, runtime bootstrap, internal worker and Traefik routing are unchanged.
5. Check the exact service images and the public health revision. A separate `verify-live` job requires an HTTP 200 response from the dashboard, its healthy status, the service name and the exact release revision. Only then does it test OpenAI and the protected route. An earlier healthy revision can keep serving requests after a failed release. Check GitHub Actions, package availability and Hostinger activity before retrying. Leave live volumes and unrelated services alone.

## Recovery

If the public check times out, verify the public health result and expected revision from a second location. Once the site is reachable, retry only the failed `verify-live` job on the current main release. It has no Hostinger credentials. The workflow keeps the release unconfirmed until the required checks pass. The public probe never restarts the project.

If a package is unavailable, keep production on the running revision. Check package status and access before retrying the failed job on current main. For an application regression, revert the problem commit through CI and use the same workflow. Do not put registry credentials in Compose, image build arguments, screenshots or incident logs.
