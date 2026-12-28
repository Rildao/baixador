// "Mostrar na pasta" reaproveitando a janela do Explorer que já está nessa pasta.
// Se nenhuma estiver (ou algo falhar), abre uma nova como de costume.
const path = require('path');
const { execFile } = require('child_process');
const { shell } = require('electron');

// Dentro do app empacotado o .ps1 fica fora do asar.
const SCRIPT = path.join(__dirname, 'reveal.ps1').replace('app.asar', 'app.asar.unpacked');

function revealInExplorer(file) {
  return new Promise((resolve) => {
    execFile('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Target', file],
      { windowsHide: true, timeout: 15000 },
      (err) => {
        if (err) { shell.showItemInFolder(file); resolve('new'); } // exit 2 = nenhuma janela nessa pasta
        else resolve('reused');
      });
  });
}

module.exports = { revealInExplorer };
