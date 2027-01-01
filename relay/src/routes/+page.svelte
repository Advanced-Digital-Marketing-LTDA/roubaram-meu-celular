<script lang="ts">
  import { enhance, type SubmitFunction } from '$app/forms';
  import { fromAction } from 'svelte/attachments';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  type FormName = 'owner' | 'ownerCode' | 'contact' | 'stop';

  const problems = {
    number: 'Comece com + e o código do país, como +55 11 98765-4321.',
    password: 'O número ou a senha está errado.',
    stopPassword: 'A senha está errada.',
    tooManyTries: 'Muitas senhas erradas. Espere 15 minutos. Se você tem outro e-mail ou um contato de confiança, use um código por e-mail ou peça ajuda ao contato.',
    tooSoon: 'Este número acabou de pedir um código. Espere 1 minuto para pedir outro.',
    tooManyCodes: 'Foram pedidos códigos demais. Espere 1 hora para pedir outro.',
    notSent: 'O e-mail não foi enviado. Peça o código de novo.',
    unconfirmed: 'O serviço de e-mail não confirmou o envio. Se o código não chegar em 1 minuto, peça outro.',
    code: 'O código está errado ou venceu. Depois de 5 erros, peça outro código.',
    signedOut: 'O pedido não foi enviado. Entre de novo e aperte o botão outra vez.'
  };
  /** Ties a field to the problem shown for it. */
  const wrongFor = (shownIn: FormName, ...about: (keyof typeof problems)[]) =>
    form?.form === shownIn && about.some(problem => problem === form.problem) ? ({ 'aria-invalid': true, 'aria-describedby': `${shownIn}-problem` } as const) : {};
  const commands = {
    stolen: 'Roubo avisado',
    stop: 'Parada pedida'
  };
  /** The command each form gives. */
  const commandOf: Partial<Record<string, string>> = { '?/stolen': 'stolen', '?/stop': 'stop', '?/ownerStop': 'stop' };
  const time = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

  const REFRESH_MS = 5000;
  /** Longer than the relay waits for the mail server. */
  const ANSWER_MS = 20_000;

  let signedIn = $derived(data.signedIn);
  let isSending = $state(false);
  let hasNoAnswer = $state(false);
  /** The log id of an error the relay answered with. Anything else that goes wrong has none. */
  let errorId = $state<string>();
  let isOffline = $state(false);
  const isWaiting = $derived(signedIn?.phones.some(({ command, receivedAt }) => command !== null && receivedAt === null));
  const needsRefresh = $derived(signedIn !== null && (isWaiting || hasNoAnswer || isOffline));

  /** Whether the phones on the screen show that the last form went through, although no answer came. */
  let wentThrough = () => false;

  let asked = 0;
  /** The newest refresh that has ended, with an answer or without one. */
  let shown = 0;
  /** Asks for the phones again. SvelteKit's own refresh would put an error page in place of the buttons when it fails. */
  async function refresh() {
    asked += 1;
    const current = asked;
    const cut = new AbortController();
    const timer = setTimeout(() => cut.abort(), ANSWER_MS);
    try {
      const response = await fetch('/phones.json', { signal: cut.signal });
      if (!response.ok) throw new Error(`The relay answered ${response.status}`);
      const fresh: Pick<typeof data, 'signedIn'> = await response.json();
      // An answer that a later one has overtaken is out of date.
      if (current < shown) return;
      shown = current;
      signedIn = fresh.signedIn;
      isOffline = false;
      if (wentThrough()) hasNoAnswer = false;
    } catch (error) {
      console.error(error);
      if (current < shown) return;
      shown = current;
      isOffline = true;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Takes the phones off the screen without asking the relay, which may not answer. */
  function forget() {
    // Any answer still on its way is out of date.
    asked += 1;
    shown = asked;
    isOffline = false;
    signedIn = null;
  }

  $effect(() => {
    if (!needsRefresh) return;
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  });

  /** Sends a form without leaving the page, and says so when no answer comes. */
  const send: SubmitFunction = ({ action, controller, formData }) => {
    isSending = true;
    hasNoAnswer = false;
    const lastCommand = () => signedIn?.phones.find(({ phoneId }) => phoneId === formData.get('phoneId'));
    const before = lastCommand()?.givenAt;
    wentThrough = () => {
      if (action.search === '?/signOut') return signedIn === null;
      const last = lastCommand();
      return commandOf[action.search] === last?.command && last?.givenAt !== before;
    };
    const giveUp = (reason: unknown) => {
      console.error('The relay did not confirm:', reason);
      isSending = false;
      hasNoAnswer = true;
      ({ id: errorId } = Object(reason));
    };
    const timer = setTimeout(() => {
      controller.abort();
      giveUp(`no answer within ${ANSWER_MS / 1000} seconds`);
    }, ANSWER_MS);
    return async ({ result, update }) => {
      clearTimeout(timer);
      if (result.type === 'error') return giveUp(result.error);
      const isEntering = signedIn === null;
      // A refused button leaves the page's data as it was, although the session has ended.
      if (action.search === '?/signOut' || result.status === 401) forget();
      if (result.type !== 'redirect' || isEntering) await update();
      else if (signedIn !== null) await refresh();
      isSending = false;
    };
  };
  const enhanced = fromAction((form: HTMLFormElement) => enhance(form, send));
</script>

<svelte:head>
  <title>Roubaram Meu Celular</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

{#snippet problem(shownIn: FormName)}
  {#if form?.form === shownIn && form.problem}<p class="problem" id="{shownIn}-problem" role="alert">{problems[form.problem]}{#if form.errorId} Código do erro: <code>{form.errorId}</code>{/if}</p>{/if}
{/snippet}

{#snippet codeForms(shownIn: 'ownerCode' | 'contact', actions: { ask: string; enter: string }, promise: string)}
  {#if form?.form === shownIn && form.codeId}
    <form method="POST" action="?/{actions.enter}" {@attach enhanced}>
      <p>Se {form.phone} {promise}.</p>
      <input type="hidden" name="codeId" value={form.codeId} />
      <input type="hidden" name="phone" value={form.phone} />
      <label for="code">Código do e-mail</label>
      <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" required {...wrongFor(shownIn, 'code')} />
      {@render problem(shownIn)}
      <button disabled={isSending}>Entrar</button>
    </form>
    <p><a href="/" data-sveltekit-reload>Pedir outro código</a></p>
  {:else}
    <form method="POST" action="?/{actions.ask}" {@attach enhanced}>
      <label for="{shownIn}Phone">Seu telefone, com +55 e DDD</label>
      <input id="{shownIn}Phone" name="phone" type="tel" autocomplete="tel" required value={form?.form === shownIn ? form.phone : ''} {...wrongFor(shownIn, 'number')} />
      {@render problem(shownIn)}
      <button disabled={isSending}>Receber o código por e-mail</button>
    </form>
  {/if}
{/snippet}

<main>
  <h1>Roubaram Meu Celular</h1>
  {#if isSending}<p role="status">Enviando…</p>{/if}
  {#if hasNoAnswer}<p class="problem" id={errorId ? 'refused' : 'no-answer'} role="alert">{#if errorId}O servidor não aceitou o pedido. Código do erro: <code>{errorId}</code>.{:else}O servidor não confirmou.{/if} {signedIn ? 'Veja a situação do celular e aperte de novo se precisar.' : 'Tente de novo.'}</p>{/if}
  {#if signedIn && isOffline}<p class="problem" id="offline" role="alert">Não foi possível atualizar. A situação abaixo pode ter mudado.</p>{/if}
  {#if signedIn}
    {#each signedIn.phones as { phoneId, ownerName, pairedAt, command, givenAt, receivedAt } (phoneId)}
      <section data-phone={phoneId}>
        <h2 id="phone-{phoneId}">Celular de {ownerName}</h2>
        <p>Pareado em {time.format(pairedAt)}</p>
        {#if command && givenAt}
          <p role="status" data-command={command} data-received={receivedAt !== null}>
            {commands[command]} em {time.format(givenAt)}.
            {receivedAt ? `O celular recebeu em ${time.format(receivedAt)}.` : 'Esperando o celular receber.'}
          </p>
        {/if}
        <form method="POST" action="?/stolen" {@attach enhanced}>
          <button disabled={isSending} aria-describedby="phone-{phoneId}" class="stolen" name="phoneId" value={phoneId}>Foi roubado</button>
        </form>
        {#if signedIn.role === 'contact'}
          <form method="POST" action="?/stop" {@attach enhanced}>
            <button disabled={isSending} aria-describedby="phone-{phoneId}" class="stop" name="phoneId" value={phoneId}>Parar</button>
          </form>
        {:else if !signedIn.canStop}
          <p>Só o contato de confiança pode pedir a parada.</p>
        {:else if form?.form === 'stop' && form.phoneId === phoneId && form.codeId && !(command === 'stop' && Number(givenAt) >= Number(form.askedAt))}
          <form method="POST" action="?/ownerStop" {@attach enhanced}>
            <p>Para parar, digite sua senha e o código que mandamos para o seu outro e-mail.</p>
            <input type="hidden" name="phoneId" value={phoneId} />
            <input type="hidden" name="codeId" value={form.codeId} />
            <input type="hidden" name="askedAt" value={form.askedAt} />
            <label for="stopPassword">Senha</label>
            <input id="stopPassword" name="password" type="password" autocomplete="off" required {...wrongFor('stop', 'stopPassword')} />
            <label for="code">Código do e-mail</label>
            <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" required {...wrongFor('stop', 'code')} />
            {@render problem('stop')}
            <button disabled={isSending} aria-describedby="phone-{phoneId}">Parar</button>
          </form>
          <p><a href="/" data-sveltekit-reload>Pedir outro código</a></p>
        {:else}
          <form method="POST" action="?/askStop" {@attach enhanced}>
            {#if form?.phoneId === phoneId && !form.codeId}{@render problem('stop')}{/if}
            <button disabled={isSending} aria-describedby="phone-{phoneId}" class="stop" name="phoneId" value={phoneId}>Parar com um código por e-mail</button>
          </form>
        {/if}
      </section>
    {:else}
      <p>Nenhum celular pareado.</p>
    {/each}
    <p><a href="https://www.gov.br/pt-br/servicos/comunicar-roubo-furto-de-aparelho-pelo-aplicativo-celular-seguro">Bloquear pelo Celular Seguro</a></p>
    <form method="POST" action="?/signOut" {@attach enhanced}><button disabled={isSending} class="plain">Sair</button></form>
  {:else}
    {#if form?.problem === 'signedOut'}<p class="problem" id="signed-out" role="alert">{problems.signedOut}</p>{/if}
    <section>
      <h2>O celular é meu</h2>
      <form method="POST" action="?/owner" {@attach enhanced}>
        <label for="ownerPhone">Seu telefone, com +55 e DDD</label>
        <input id="ownerPhone" name="phone" type="tel" autocomplete="off" required value={form?.form === 'owner' ? form.phone : ''} {...wrongFor('owner', 'number', 'password')} />
        <label for="password">Senha para avisar o roubo</label>
        <input id="password" name="password" type="password" autocomplete="off" required {...wrongFor('owner', 'password')} />
        {@render problem('owner')}
        <button disabled={isSending}>Entrar</button>
      </form>
    </section>
    <section>
      <h2>O celular é meu e estou sem a senha</h2>
      {@render codeForms('ownerCode', { ask: 'ownerCode', enter: 'ownerEnter' }, 'for de um dono com outro e-mail cadastrado, o código chega nele')}
    </section>
    <section>
      <h2>Sou o contato de confiança</h2>
      {@render codeForms('contact', { ask: 'code', enter: 'contact' }, 'for de um contato de confiança, o código chega por e-mail')}
    </section>
  {/if}
</main>

<style>
  :global(body) { margin: 0; font-family: system-ui, sans-serif; line-height: 1.5; }
  main { max-width: 32rem; margin: 2rem auto; padding: 0 1.5rem; }
  section { margin: 1.5rem 0; padding: 0 1rem 1rem; border: 1px solid #767676; border-radius: 0.5rem; }
  label { display: block; margin-top: 1rem; }
  input { box-sizing: border-box; width: 100%; padding: 0.75rem; font: inherit; border: 1px solid #767676; border-radius: 0.25rem; }
  input[aria-invalid='true'] { border-color: #b00020; }
  .problem { margin: 0.5rem 0 0; color: #b00020; }
  button { width: 100%; margin-top: 1rem; padding: 1rem; font: inherit; font-weight: 600; color: #fff; background: #1a1a1a; border: 0; border-radius: 0.5rem; cursor: pointer; }
  button:disabled { opacity: 0.6; }
  .stolen { background: #b00020; }
  .stop { margin-top: 2rem; }
  .plain { color: #1a1a1a; background: #fff; border: 1px solid #767676; }
</style>
