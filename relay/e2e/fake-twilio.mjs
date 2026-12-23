// Stands in for api.twilio.com in the end-to-end tests, so no SMS is ever sent. It takes messages over HTTPS as Twilio
// does, and gives the last one sent to a number at http://<host>:8080/?to=<number>.
import { readFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'node:https';
import { text } from 'node:stream/consumers';

const { TWILIO_ACCOUNT_SID: account, TWILIO_AUTH_TOKEN: token, TWILIO_FROM_NUMBER: from } = process.env;
if (!account || !token || !from) throw new Error('Set the TWILIO_ variables the relay was given');
const signedIn = `Basic ${Buffer.from(`${account}:${token}`).toString('base64')}`;
const messages = new Map();

createServer({ key: readFileSync('/certs/key.pem'), cert: readFileSync('/certs/cert.pem') }, async (request, response) => {
  const sent = new URLSearchParams(await text(request));
  const isMessage = request.method === 'POST' && request.url === `/2010-04-01/Accounts/${account}/Messages.json`;
  if (!isMessage || request.headers.authorization !== signedIn || sent.get('From') !== from) {
    console.error(`Refused ${request.method} ${request.url}: signed in ${request.headers.authorization === signedIn}, from ${sent.get('From')}`);
    response.writeHead(400).end('{"code": 20001}');
    return;
  }
  messages.set(sent.get('To'), sent.get('Body'));
  response.writeHead(201).end('{}');
}).listen(443);

createHttpServer((request, response) => {
  const message = messages.get(new URL(request.url, 'http://localhost').searchParams.get('to'));
  response.writeHead(message === undefined ? 404 : 200).end(message);
}).listen(8080);
