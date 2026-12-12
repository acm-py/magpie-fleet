import { copyFile } from 'node:fs/promises'

for (const file of ['index.html', 'style.css']) {
  await copyFile(`src/client/${file}`, `dist/client/${file}`)
}
