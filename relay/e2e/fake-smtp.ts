// Stands in for the mail server in the end-to-end tests, so no email is ever sent. It gives the last email to an address
// at http://<host>:8080/?to=<address>.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { startSmtpServer } from '../test/smtp-server.ts';

const { SMTP_PORT: port, SMTP_TLS: tls, SMTP_USER: user, SMTP_PASSWORD: password } = process.env;
if (!port || !user || !password || (tls !== 'implicit' && tls !== 'starttls')) throw new Error('Set the SMTP_ variables the relay was given');
const { received } = await startSmtpServer({ key: readFileSync('/certs/key.pem', 'utf8'), cert: readFileSync('/certs/cert.pem', 'utf8'), tls, user, password }, Number(port));

createServer((request, response) => {
  const to = String(new URL(String(request.url), 'http://localhost').searchParams.get('to'));
  const email = received.findLast(sent => sent.to.includes(to));
  response.writeHead(email === undefined ? 404 : 200).end(email?.text);
}).listen(8080);
