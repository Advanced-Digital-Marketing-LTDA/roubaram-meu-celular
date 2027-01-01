import { createServer, type Socket } from 'node:net';
import { createServer as createTlsServer, TLSSocket } from 'node:tls';

export type Received = { from: string; to: string[]; subject: string; text: string };

/** Where a server refuses: at the sign-in, the sender, one recipient, or the message itself. */
export type Refusal = { at: 'AUTH' | 'MAIL' | 'RCPT' | 'DATA'; status: number; recipients?: string[] };

export interface SmtpOptions {
  key: string;
  cert: string;
  tls: 'implicit' | 'starttls';
  user: string;
  password: string;
  refusal?: Refusal;
  /** What the server does in place of its answer to the message. */
  ending?: 'silent' | 'hang up';
  /** Takes mail without offering encryption or a sign-in, as a broken or hostile server would. */
  isPlain?: boolean;
  /** Takes encrypted mail from anyone, without offering a sign-in. */
  isOpen?: boolean;
}

/** Undoes the quoted-printable form in which the relay sends text. */
const decodeText = (sent: string) => Buffer.from(sent.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))), 'latin1').toString('utf8');

/** Undoes the encoded words in which a header holds letters with accents. */
const decodeHeader = (sent: string) =>
  sent
    .replace(/\?=\s+=\?/g, '?==?')
    .replace(/=\?utf-8\?([bq])\?([^?]*)\?=/gi, (_, form: string, word: string) => (form.toLowerCase() === 'b' ? Buffer.from(word, 'base64').toString('utf8') : decodeText(word.replaceAll('_', ' '))));

function readMessage(raw: string) {
  const end = raw.indexOf('\r\n\r\n');
  const headers = raw.slice(0, end).replace(/\r\n(?=[ \t])/g, '');
  return { subject: decodeHeader(String(/^Subject: (.*)$/m.exec(headers)?.[1])), text: decodeText(raw.slice(end + 4).replace(/^\.\./gm, '.')).replaceAll('\r\n', '\n') };
}

/** An SMTP server for tests. It keeps what it gets, refuses what it is told to, and never sends mail on. */
export function startSmtpServer(options: SmtpOptions, port = 0) {
  const { key, cert, refusal, user, password } = options;
  const received: Received[] = [];
  /** Every line that arrived without encryption. */
  const inTheClear: string[] = [];
  const open = new Set<Socket>();

  function talk(socket: Socket, isEncrypted: boolean, isGreeted = true) {
    const say = (line: string) => socket.write(`${line}\r\n`);
    const refusesAt = (at: Refusal['at']) => refusal?.at === at;
    let waiting = '';
    let isSignedIn = false;
    let from = '';
    let to: string[] = [];
    let content: string | null = null;

    function answer(line: string) {
      if (!isEncrypted) inTheClear.push(line);
      const [verb, ...rest] = line.split(' ');
      const argument = rest.join(' ');
      switch (verb.toUpperCase()) {
        case 'EHLO':
          say('250-test');
          if (!isEncrypted && !options.isPlain) say('250-STARTTLS');
          return say(isEncrypted && !options.isOpen ? '250 AUTH PLAIN' : '250 8BITMIME');
        case 'STARTTLS':
          if (options.isPlain) return say('502 no');
          say('220 go');
          socket.removeListener('data', take);
          return talk(new TLSSocket(socket, { isServer: true, key, cert }), true, false);
        case 'AUTH':
          if (options.isOpen) return say('502 no');
          if (refusesAt('AUTH')) return say(`${refusal!.status} no ${user}`);
          isSignedIn = argument === `PLAIN ${Buffer.from(`\0${user}\0${password}`).toString('base64')}`;
          return say(isSignedIn ? '235 welcome' : '535 wrong');
        case 'MAIL':
          from = String(/<(.*?)>/.exec(argument)?.[1]);
          to = [];
          if (refusesAt('MAIL')) return say(`${refusal!.status} no ${from}`);
          return say(isSignedIn || options.isPlain || options.isOpen ? '250 ok' : '530 sign in first');
        case 'RCPT': {
          const recipient = String(/<(.*?)>/.exec(argument)?.[1]);
          if (refusesAt('RCPT') && (refusal!.recipients ?? [recipient]).includes(recipient)) return say(`${refusal!.status} no ${recipient}`);
          to.push(recipient);
          return say('250 ok');
        }
        case 'DATA':
          if (to.length === 0) return say('503 no recipients');
          content = '';
          return say('354 go');
        case 'QUIT':
          say('221 bye');
          return socket.end();
        default:
          return say('250 ok');
      }
    }

    function take(chunk: Buffer) {
      waiting += chunk.toString('latin1');
      for (let end = waiting.indexOf('\r\n'); end !== -1; end = waiting.indexOf('\r\n')) {
        const line = waiting.slice(0, end);
        waiting = waiting.slice(end + 2);
        if (content === null) {
          answer(line);
          if (/^starttls$/i.test(line) && !options.isPlain) return;
        } else if (line !== '.') {
          content += `${line}\r\n`;
        } else {
          const message = readMessage(content);
          content = null;
          if (options.ending === 'hang up') return socket.destroy();
          if (options.ending === 'silent') return;
          if (refusesAt('DATA')) {
            say(`${refusal!.status} no ${to.join(' ')}`);
          } else {
            received.push({ from, to, ...message });
            say('250 taken');
          }
        }
      }
    }

    open.add(socket);
    socket.on('close', () => open.delete(socket));
    // A client that does not trust the certificate cuts the connection.
    socket.on('error', () => socket.destroy());
    socket.on('data', take);
    if (isGreeted) say('220 test');
  }

  const server = options.tls === 'implicit' ? createTlsServer({ key, cert }, socket => talk(socket, true)) : createServer(socket => talk(socket, false));
  return new Promise<{ port: number; received: Received[]; inTheClear: string[]; stop(): Promise<void> }>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => {
      resolve({
        port: (server.address() as { port: number }).port,
        received,
        inTheClear,
        stop: () => new Promise(done => {
          server.close(() => done());
          for (const socket of open) socket.destroy();
        })
      });
    });
  });
}
