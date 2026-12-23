<script lang="ts">
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { fromAction } from 'svelte/attachments';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const enhanced = fromAction(enhance);

  const problems = {
    number: 'Comece com + e o código do país, como +55 11 98765-4321.',
    password: 'O número ou a senha está errado.',
    tooManyTries: 'Muitas senhas erradas. Espere 15 minutos.',
    tooManyCodes: 'Este número pediu códigos demais. Espere 1 minuto. Cada número recebe até 5 códigos por hora.',
    notSent: 'O SMS não foi enviado. Peça o código de novo.',
    code: 'O código está errado ou venceu.',
    signedOut: 'O pedido não foi enviado. Entre de novo e aperte o botão outra vez.'
  };
  const commands = {
    stolen: 'Roubo avisado',
    stop: 'Parada pedida'
  };
  const time = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });

  // A refused button leaves the page's data as it was, so the answer itself says that the session has ended.
  const signedIn = $derived(form?.problem === 'signedOut' ? null : data.signedIn);
  const isWaiting = $derived(signedIn?.phones.some(({ command, receivedAt }) => command !== null && receivedAt === null));
  $effect(() => {
    if (!isWaiting) return;
    const timer = setInterval(invalidateAll, 5000);
    return () => clearInterval(timer);
  });
</script>

<svelte:head>
  <title>Roubaram Meu Celular</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

{#snippet problem(shownIn: 'owner' | 'contact')}
  {#if form?.form === shownIn && form.problem}<p class="problem" id="{shownIn}-problem" role="alert">{problems[form.problem]}</p>{/if}
{/snippet}

<main>
  <h1>Roubaram Meu Celular</h1>
  {#if signedIn}
    {#each signedIn.phones as { phoneId, ownerName, pairedAt, command, givenAt, receivedAt } (phoneId)}
      <section data-phone={phoneId}>
        <h2>Celular de {ownerName}</h2>
        <p>Pareado em {time.format(pairedAt)}</p>
        {#if command && givenAt}
          <p role="status" data-command={command} data-received={receivedAt !== null}>
            {commands[command]} em {time.format(givenAt)}.
            {receivedAt ? `O celular recebeu em ${time.format(receivedAt)}.` : 'Esperando o celular receber.'}
          </p>
        {/if}
        <form method="POST" action="?/stolen" {@attach enhanced}>
          <button class="stolen" name="phoneId" value={phoneId}>Foi roubado</button>
        </form>
        {#if signedIn.role === 'contact'}
          <form method="POST" action="?/stop" {@attach enhanced}>
            <button class="stop" name="phoneId" value={phoneId}>Parar</button>
          </form>
        {/if}
      </section>
    {:else}
      <p>Nenhum celular pareado.</p>
    {/each}
    <p><a href="https://www.gov.br/pt-br/servicos/comunicar-roubo-furto-de-aparelho-pelo-aplicativo-celular-seguro">Bloquear pelo Celular Seguro</a></p>
    <form method="POST" action="?/signOut" {@attach enhanced}><button class="plain">Sair</button></form>
  {:else}
    {#if form?.problem === 'signedOut'}<p class="problem" id="signed-out" role="alert">{problems.signedOut}</p>{/if}
    <section>
      <h2>O celular é meu</h2>
      <form method="POST" action="?/owner" {@attach enhanced}>
        <label for="ownerPhone">Seu telefone, com +55 e DDD</label>
        <input id="ownerPhone" name="phone" type="tel" autocomplete="off" required value={form?.form === 'owner' ? form.phone : ''} />
        <label for="password">Senha para avisar o roubo</label>
        <input id="password" name="password" type="password" autocomplete="off" required />
        {@render problem('owner')}
        <button>Entrar</button>
      </form>
    </section>
    <section>
      <h2>Sou o contato de confiança</h2>
      {#if form?.codeId}
        <form method="POST" action="?/contact" {@attach enhanced}>
          <p>Se {form.phone} é de um contato de confiança, o código chega por SMS.</p>
          <input type="hidden" name="codeId" value={form.codeId} />
          <input type="hidden" name="phone" value={form.phone} />
          <label for="code">Código do SMS</label>
          <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" required />
          {@render problem('contact')}
          <button>Entrar</button>
        </form>
        <p><a href="/" data-sveltekit-reload>Pedir outro código</a></p>
      {:else}
        <form method="POST" action="?/code" {@attach enhanced}>
          <label for="contactPhone">Seu telefone, com +55 e DDD</label>
          <input id="contactPhone" name="phone" type="tel" autocomplete="tel" required value={form?.form === 'contact' ? form.phone : ''} />
          {@render problem('contact')}
          <button>Receber o código por SMS</button>
        </form>
      {/if}
    </section>
  {/if}
</main>

<style>
  :global(body) { margin: 0; font-family: system-ui, sans-serif; line-height: 1.5; }
  main { max-width: 32rem; margin: 2rem auto; padding: 0 1.5rem; }
  section { margin: 1.5rem 0; padding: 0 1rem 1rem; border: 1px solid #767676; border-radius: 0.5rem; }
  label { display: block; margin-top: 1rem; }
  input { box-sizing: border-box; width: 100%; padding: 0.75rem; font: inherit; border: 1px solid #767676; border-radius: 0.25rem; }
  .problem { margin: 0.5rem 0 0; color: #b00020; }
  button { width: 100%; margin-top: 1rem; padding: 1rem; font: inherit; font-weight: 600; color: #fff; background: #1a1a1a; border: 0; border-radius: 0.5rem; cursor: pointer; }
  .stolen { background: #b00020; }
  .stop { margin-top: 2rem; }
  .plain { color: #1a1a1a; background: #fff; border: 1px solid #767676; }
</style>
