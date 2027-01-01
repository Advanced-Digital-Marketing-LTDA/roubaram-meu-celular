import { once } from 'node:events';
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
const decodeText = (sent: string) => Buffer.from(sent.replaceAll('=\r\n', '').replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16))), 'latin1').toString('utf8');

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

/** What the server got: whole emails, and every line that arrived without encryption. */
type Log = { received: Received[]; inTheClear: string[] };

const addressIn = (argument: string) => argument.slice(argument.indexOf('<') + 1, argument.indexOf('>'));

type Command = { verb: string; argument: string };

function readCommand(line: string): Command {
  const [verb] = line.split(' ');
  return { verb: verb.toUpperCase(), argument: line.slice(verb.length + 1) };
}

/** One client's talk with the server, from the greeting to the end. */
class Conversation {
  readonly #options: SmtpOptions;
  readonly #log: Log;
  readonly #socket: Socket;
  readonly #isEncrypted: boolean;
  #waiting = '';
  #isSignedIn = false;
  #from = '';
  #to: string[] = [];
  #content: string[] | null = null;

  constructor(options: SmtpOptions, log: Log, { socket, isEncrypted }: { socket: Socket; isEncrypted: boolean }) {
    this.#options = options;
    this.#log = log;
    this.#socket = socket;
    this.#isEncrypted = isEncrypted;
  }

  listen() {
    // A client that does not trust the certificate cuts the connection.
    this.#socket.on('error', () => this.#socket.destroy());
    this.#socket.on('data', this.#take);
  }

  say(line: string) {
    this.#socket.write(`${line}\r\n`);
  }

  readonly #take = (chunk: Buffer) => {
    const lines = (this.#waiting + chunk.toString('latin1')).split('\r\n');
    this.#waiting = String(lines.pop());
    for (const line of lines) {
      if (!this.#isEncrypted) this.#log.inTheClear.push(line);
      if (this.#content === null) this.#answer(readCommand(line));
      else if (line === '.') this.#finish(this.#content);
      else this.#content.push(line);
    }
  };

  #answer(command: Command) {
    switch (command.verb) {
      case 'EHLO': return this.#greet();
      case 'STARTTLS': return this.#encrypt();
      case 'AUTH': return this.#signIn(command);
      case 'MAIL': return this.#start(command);
      case 'RCPT': return this.#address(command);
      case 'DATA': return this.#open();
      case 'QUIT': return this.#end();
      default: return this.say('250 ok');
    }
  }

  #greet() {
    const { isPlain, isOpen } = this.#options;
    const offer = this.#isEncrypted ? !isOpen && 'AUTH PLAIN' : !isPlain && 'STARTTLS';
    this.say('250-test');
    this.say(`250 ${offer || '8BITMIME'}`);
  }

  #encrypt() {
    if (this.#options.isPlain) return this.say('502 no');
    this.say('220 go');
    this.#socket.removeListener('data', this.#take);
    const { key, cert } = this.#options;
    new Conversation(this.#options, this.#log, { socket: new TLSSocket(this.#socket, { isServer: true, key, cert }), isEncrypted: true }).listen();
  }

  #signIn({ argument }: Command) {
    const { user, password, isOpen } = this.#options;
    if (isOpen) return this.say('502 no');
    if (this.#refuses({ at: 'AUTH', about: user })) return;
    const login = Buffer.from(['', user, password].join('\0')).toString('base64');
    this.#isSignedIn = argument === `PLAIN ${login}`;
    this.say(this.#isSignedIn ? '235 welcome' : '535 wrong');
  }

  #start({ argument }: Command) {
    this.#from = addressIn(argument);
    this.#to = [];
    if (this.#refuses({ at: 'MAIL', about: this.#from })) return;
    const takesAnyone = this.#options.isPlain || this.#options.isOpen;
    this.say(this.#isSignedIn || takesAnyone ? '250 ok' : '530 sign in first');
  }

  #address({ argument }: Command) {
    const recipient = addressIn(argument);
    const isTaken = this.#options.refusal?.recipients?.includes(recipient) === false;
    if (!isTaken && this.#refuses({ at: 'RCPT', about: recipient })) return;
    this.#to.push(recipient);
    this.say('250 ok');
  }

  #open() {
    if (this.#to.length === 0) return this.say('503 no recipients');
    this.#content = [];
    this.say('354 go');
  }

  #end() {
    this.say('221 bye');
    this.#socket.end();
  }

  /** Refuses if the server was told to refuse here. The answer names what it is about, as real servers do. */
  #refuses({ at, about }: { at: Refusal['at']; about: string }): boolean {
    const { refusal } = this.#options;
    if (refusal?.at !== at) return false;
    this.say(`${refusal.status} no ${about}`);
    return true;
  }

  #finish(content: string[]) {
    this.#content = null;
    const { ending } = this.#options;
    if (ending === 'hang up') this.#socket.destroy();
    if (ending !== undefined || this.#refuses({ at: 'DATA', about: this.#to.join(' ') })) return;
    this.#log.received.push({ from: this.#from, to: this.#to, ...readMessage(`${content.join('\r\n')}\r\n`) });
    this.say('250 taken');
  }
}

/** An SMTP server for tests. It keeps what it gets, refuses what it is told to, and never sends mail on. */
export async function startSmtpServer(options: SmtpOptions, port = 0) {
  const log: Log = { received: [], inTheClear: [] };
  const open = new Set<Socket>();
  const isEncrypted = options.tls === 'implicit';
  const greet = (socket: Socket) => {
    open.add(socket);
    socket.on('close', () => open.delete(socket));
    const conversation = new Conversation(options, log, { socket, isEncrypted });
    conversation.listen();
    conversation.say('220 test');
  };
  const server = isEncrypted ? createTlsServer({ key: options.key, cert: options.cert }, greet) : createServer(greet);
  server.listen(port);
  await once(server, 'listening');
  const stop = async () => {
    const closed = once(server, 'close');
    server.close();
    for (const socket of open) socket.destroy();
    await closed;
  };
  return { ...log, port: (server.address() as { port: number }).port, stop };
}
