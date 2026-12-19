# Pixelspaces Walkthroughs on GitHub Pages

This is a static site. The viewer, logo and renderer live in `viewer/`. The sample scene and its settings live in `projects/demo/`. No server, build step or installation is required on GitHub Pages.

## Publish

1. Unzip the package. Upload the extracted contents to the root of a GitHub repository, including `index.html`, `.nojekyll`, `viewer/` and `projects/`.
2. In the repository, open **Settings → Pages**. Under **Build and deployment**, choose **Deploy from a branch**, select **main** and **/(root)**, then save. If the repository uses a different branch name, choose that branch.
3. Open the Pages URL once GitHub shows that the deployment is live. A typical project link is `https://YOUR-NAME.github.io/YOUR-REPO/?project=demo`.

Use this public hosting setup for projects cleared for public viewing and downloads. The package contains the sample room and no client splat.

## Add or swap a scene

1. Create a folder such as `projects/lucky-cat/`. Use lower-case letters, digits and hyphens in the folder name.
2. Put the splat in that folder, for example `Lucky Cat_22 Bishopsgate.ply` or `Lucky Cat_22 Bishopsgate.sog`.
3. Create a `project.json` beside the splat. Enter its exact filename including spaces, capitalization and extension.

   ```json
   {
     "scene": "Lucky Cat_22 Bishopsgate.sog",
     "up": "supersplat"
   }
   ```

   Choose `supersplat` for an export in standard SuperSplat orientation, `z` for a 3ds Max or Spirula export in the Lucky Cat coordinate convention, or `y` if the scene already uses browser coordinates. Check the orientation on the published page.

4. Commit the project folder and open `https://YOUR-NAME.github.io/YOUR-REPO/?project=lucky-cat`. To replace the scene at the same link, update that folder and its manifest. To change the scene that opens at the site root, set `defaultProject` in `projects/site.json` to the desired folder name.

The first underscore in the filename separates the top and bottom title lines. If there is no underscore, the title uses the filename stem and the second line is blank. Changing the filename and the manifest's `scene` value updates both title lines. No viewer code needs editing.

## Optional Walk and tour assets

- For Walk mode, include the matching SuperSplat v1.1 collision pair in the same folder. Set `"collision": "collision.voxel.json"` in the manifest, with `collision.voxel.bin` alongside it. The voxel data must match the splat's scale and transform. Without collision, a surface click still zooms toward the point.
- For camera settings and hotspots, add the exported SuperSplat settings file and set `"settings": "settings.json"`. The sample manifest shows how to define a walk start and inline tour stops.

## File size

GitHub's browser uploader accepts files up to 25 MiB each. Regular Git pushes allow files up to 100 MiB each. Git LFS is unavailable on GitHub Pages. The sample fits the browser uploader. For a large raw PLY like Lucky Cat, export a compressed standalone SOG and check its size before uploading. A single published Pages site cannot exceed 1 GB.

[GitHub Pages setup](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [GitHub file limits](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github) · [Git LFS limitations](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-git-large-file-storage) · [GitHub Pages site limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)

PlayCanvas is included under the MIT license in `viewer/vendor/`.
