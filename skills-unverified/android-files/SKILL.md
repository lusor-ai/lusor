---
name: android-files
description: Find, open or create a folder in Downloads or an existing subfolder with Android Files (DocumentsUI). Check the exact path before retrying a request.
keywords: [android files, documentsui, downloads, new folder, subfolder, duplicate]
platform: android
app_package: com.google.android.documentsui
---

# Find or create a folder in Downloads

1. Open Files. Stop if another app asks you to `Save` or `Use this folder`. Open the navigation drawer (`Show roots`) and choose `Downloads`. Clear any search or file type filter.
2. Open each parent folder in order. Check the breadcrumb path after each tap. The heading `Files in Downloads` also appears in subfolders. A fresh screen read can omit other folders. If the path is hidden, choose `Downloads` from the drawer and retrace it once. Stop if you cannot verify the parent.
3. Match the full folder name. For `Receipts`, skip `ReceiptsOld` and `Receipts (1)`. Open the exact folder, verify its path and stop. If a file has that name or the match is unclear, report the conflict and stop. Never rename or delete anything.
4. Check the entire unfiltered list. If it looks incomplete, read it again once. Stop if you still cannot tell whether the folder exists. Create it only if the user requested it and you confirmed the name is free. Choose `More options` > `New folder`. Enter only the final name in `Folder name`, check the spelling and tap `OK` once.
5. Files may leave you in the parent. Read the list again, open the exact folder and verify its path. If the result is unclear, revisit the parent once. Submitting `Receipts` twice can silently create `Receipts (1)`. If you still cannot verify the path, say so and stop without submitting again.
