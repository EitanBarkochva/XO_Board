import { readFileSync, existsSync } from 'node:fs';

const requiredFiles = ['index.html', 'src/main.js', 'src/styles.css'];
for (const file of requiredFiles) {
  if (!existsSync(file)) throw new Error(`Missing required file: ${file}`);
}

const html = readFileSync('index.html', 'utf8');
const js = readFileSync('src/main.js', 'utf8');
const css = readFileSync('src/styles.css', 'utf8');

const checks = [
  [html.includes('dir="rtl"'), 'HTML must declare RTL direction'],
  [html.includes('/src/main.js'), 'HTML must load the main JavaScript module'],
  [js.includes('SpeechRecognition') && js.includes('speechSynthesis'), 'App must include voice recognition and speech synthesis hooks'],
  [js.includes('ייצא לאקסל'), 'App must include Excel export UI'],
  [css.includes('@media'), 'Styles must include responsive media queries'],
];

const failures = checks.filter(([passed]) => !passed).map(([, message]) => message);
if (failures.length) {
  throw new Error(`Static validation failed:\n- ${failures.join('\n- ')}`);
}

console.log('Static app validation passed.');
