/**
 * Hearth AI — Google Drive Storage Bridge (Runs under YOUR Google Account · Uses your 2 TB Drive!)
 *
 * Target Folder: My Drive > Gemini/AI > AI Storge
 *
 * Setup (takes ~2 minutes, 100% free, no OAuth expiration):
 * 1. Go to https://script.google.com/ -> Click "New project" -> Name it "Hearth AI Drive Bridge".
 * 2. Paste this entire file into Code.gs and save.
 * 3. Go to Project Settings (gear icon) -> Script Properties -> Add script property:
 *      Property: BRIDGE_SECRET
 *      Value:    <make up any strong random password, e.g. hearth-drive-9x8k2m4p>
 *    (Optional: if you want to pin the exact folder ID from the Drive URL, add FOLDER_ID too;
 *     otherwise it automatically finds "My Drive > Gemini/AI > AI Storge"!)
 * 4. Click "Deploy" -> "New deployment" -> Type: "Web app":
 *      - Execute as: Me (your Gmail account)
 *      - Who has access: Anyone
 *    Click Deploy, authorize Drive access once, and copy the Web App URL (https://script.google.com/macros/s/.../exec).
 * 5. Add two secrets in your Cloudflare Worker (`hearth-ai-proxy`):
 *      - DRIVE_BRIDGE_URL    = <your Web App URL>
 *      - DRIVE_BRIDGE_SECRET = <the exact same BRIDGE_SECRET you set in step 3>
 */

function getSecret_() {
  return PropertiesService.getScriptProperties().getProperty('BRIDGE_SECRET') || '';
}

function getOrCreateRootFolder_() {
  var explicitId = PropertiesService.getScriptProperties().getProperty('FOLDER_ID');
  if (explicitId) {
    return DriveApp.getFolderById(explicitId);
  }
  var root = DriveApp.getRootFolder();
  var parentIter = root.getFoldersByName('Gemini/AI');
  var parentFolder = parentIter.hasNext() ? parentIter.next() : root.createFolder('Gemini/AI');
  var storageIter = parentFolder.getFoldersByName('AI Storge');
  return storageIter.hasNext() ? storageIter.next() : parentFolder.createFolder('AI Storge');
}

function getOrCreateUserFolder_(uid) {
  var safeUid = String(uid || 'shared').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  var base = getOrCreateRootFolder_();
  var iter = base.getFoldersByName(safeUid);
  return iter.hasNext() ? iter.next() : base.createFolder(safeUid);
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents || '{}');
    var expected = getSecret_();
    if (!expected || payload.secret !== expected) {
      return jsonOut_({ ok: false, error: 'Unauthorized bridge secret.' });
    }

    if (payload.action === 'upload') {
      var folder = getOrCreateUserFolder_(payload.uid);
      var bytes = Utilities.base64Decode(payload.base64 || '');
      var blob = Utilities.newBlob(
        bytes,
        payload.mimeType || 'application/octet-stream',
        payload.fileName || 'file.bin'
      );
      var file = folder.createFile(blob);
      return jsonOut_({
        ok: true,
        fileId: file.getId(),
        name: file.getName(),
        size: file.getSize(),
      });
    }

    if (payload.action === 'download') {
      var target = DriveApp.getFileById(payload.fileId);
      var b = target.getBlob();
      return jsonOut_({
        ok: true,
        mimeType: b.getContentType(),
        name: target.getName(),
        base64: Utilities.base64Encode(b.getBytes()),
      });
    }

    if (payload.action === 'ping') {
      var f = getOrCreateRootFolder_();
      return jsonOut_({ ok: true, folderName: f.getName(), folderId: f.getId() });
    }

    return jsonOut_({ ok: false, error: 'Unknown action.' });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}
