// Testing web server to validate that headers are being set correctly.

import express from 'express'

const app = express();
const port = 3000;

app.get('/obscure/slow.html', (req, res) => {
  const delayMs = Number(req.query.delay_ms)

  setTimeout(() => {
    res.sendFile('page.html', { root: './tests/scripts/express/static/obscure' })
  }, delayMs)
})

app.use(express.static('./tests/scripts/express/static'))

app.listen(port, () => {
  console.log(process.cwd())
  console.log(`Server running on port ${port}...`);
});
