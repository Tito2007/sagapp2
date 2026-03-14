// Electron Main Process Entry Point
require('dotenv').config();
const path = require('path');

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (require('electron-squirrel-startup')) {
  // eslint-disable-next-line no-process-exit
  process.exit(0);
}

// Load the src/main/main.js file
require(path.join(__dirname, 'src', 'main', 'main.js'));
