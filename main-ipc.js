// Saving files: the page hands over a file name and bytes, the user picks where it goes.
const {ipcMain, BrowserWindow} = require('electron');
const path = require('path');
const fs = require('fs/promises');

const cleanName = name => path.basename(String(name || 'file')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 200) || 'file';

function registerIpc({dialog, downloadsDir}) {
  ipcMain.handle('qe:save', async (event, filename, bytes) => {
    if (!(bytes instanceof Uint8Array)) throw new Error('Nothing to save');
    const name = cleanName(filename), ext = path.extname(name).slice(1);
    const win = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showSaveDialog(win, {
      title: 'Save file',
      defaultPath: path.join(downloadsDir(), name),
      filters: ext ? [{name: ext.toUpperCase() + ' file', extensions: [ext]}, {name: 'All files', extensions: ['*']}] : []
    });
    if (result.canceled || !result.filePath) return false;
    await fs.writeFile(result.filePath, bytes);
    return true;
  });
}

module.exports = {registerIpc, cleanName};
