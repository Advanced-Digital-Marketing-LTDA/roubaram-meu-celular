<script lang="ts">
  import type { PageProps } from './$types';

  let { form }: PageProps = $props();
  const refused = $derived(form?.values ? form : null);
  const wrongPassword = $derived(refused?.invalid.includes('ownerPassword'));
  const people = [
    { who: 'owner', title: 'Dono do celular' },
    { who: 'contact', title: 'Contato de confiança, se tiver' }
  ] as const;
  const fields = [
    { field: 'Name', label: 'Nome', type: 'text', required: true, hint: 'Escreva o nome, com até 100 letras.' },
    { field: 'Phone', label: 'Telefone', type: 'tel', required: true, hint: 'Comece com + e o código do país, como +55 11 98765-4321.' },
    { field: 'Whatsapp', label: 'WhatsApp, se for outro número', type: 'tel', required: false, hint: 'Comece com + e o código do país, como +55 11 98765-4321.' },
    { field: 'Email', label: 'E-mail', type: 'email', required: true, hint: 'Confira o e-mail.' }
  ] as const;
  const unlikeOwner: Partial<Record<string, string>> = {
    contactPhone: ' Use um número diferente do número do dono.',
    contactEmail: ' Use um e-mail diferente do e-mail do dono. Se este contato já ajuda outro dono, use o mesmo e-mail de lá.'
  };
  const wrongOtherEmails = $derived(refused?.invalid.includes('ownerOtherEmails'));
  const inputs = $derived(
    people.map(({ who, title }) => ({
      who,
      title,
      rows: fields.map(({ field, ...row }) => {
        const name = `${who}${field}` as const;
        const hint = `${row.hint}${unlikeOwner[name] ?? ''}`;
        return { ...row, hint, required: row.required && who === 'owner', name, value: refused?.values[name], wrong: refused?.invalid.includes(name) };
      })
    }))
  );
</script>

<svelte:head>
  <title>Parear celular</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<main>
  <h1>Parear celular</h1>
  {#if form?.qr}
    <p>Abra o app no celular e aponte a câmera para este código.</p>
    <svg viewBox="0 0 {form.qr.size} {form.qr.size}" role="img" aria-label="Código QR para parear o celular" shape-rendering="crispEdges">
      <rect width="100%" height="100%" fill="#fff" />
      <path d={form.qr.path} fill="#000" />
    </svg>
    <p>O código vale por 10 minutos e para um só celular.</p>
    <p><a href="/parear" data-sveltekit-reload>Parear outro celular</a></p>
  {:else}
    <form method="POST">
      <label for="setupKey">Chave de configuração</label>
      <input id="setupKey" name="setupKey" type="password" autocomplete="off" required aria-invalid={refused?.wrongKey} aria-describedby={refused?.wrongKey ? 'setupKey-hint' : undefined} />
      {#if refused?.wrongKey}<p class="hint" id="setupKey-hint" role="alert">A chave está errada.</p>{/if}
      {#each inputs as { who, title, rows } (who)}
        <fieldset>
          <legend>{title}</legend>
          {#if who === 'contact'}<p class="note">Deixe tudo em branco se o dono não tiver um contato.</p>{/if}
          {#each rows as { name, label, type, required, hint, value, wrong } (name)}
            <label for={name}>{label}</label>
            <input id={name} {name} {type} {required} {value} autocomplete="off" aria-invalid={wrong} aria-describedby={wrong ? `${name}-hint` : undefined} />
            {#if wrong}<p class="hint" id="{name}-hint" role="alert">{hint}</p>{/if}
          {/each}
          {#if who === 'owner'}
            <label for="ownerOtherEmails">E-mails que não abrem neste celular</label>
            <input id="ownerOtherEmails" name="ownerOtherEmails" type="email" multiple autocomplete="off" value={refused?.values.ownerOtherEmails} aria-invalid={wrongOtherEmails} aria-describedby="ownerOtherEmails-hint" />
            <p class={wrongOtherEmails ? 'hint' : 'note'} id="ownerOtherEmails-hint" role={wrongOtherEmails ? 'alert' : undefined}>Até 5, separados por vírgula, e nenhum igual ao e-mail acima. Os códigos do dono vão para eles. Sem eles, o dono só entra com a senha e não pode parar o modo roubado pela página. Quem não tem contato de confiança precisa de pelo menos um.</p>
            <label for="ownerPassword">Senha para avisar o roubo</label>
            <input id="ownerPassword" name="ownerPassword" type="password" autocomplete="off" required minlength="8" maxlength="100" aria-invalid={wrongPassword} aria-describedby="ownerPassword-hint" />
            <p class={wrongPassword ? 'hint' : 'note'} id="ownerPassword-hint" role={wrongPassword ? 'alert' : undefined}>Use de 8 a 100 letras, números ou sinais. Com ela, o dono avisa o roubo de qualquer celular. Para parar, ele usa a senha e um código por e-mail.</p>
          {/if}
        </fieldset>
      {/each}
      <button>Mostrar o código QR</button>
    </form>
  {/if}
</main>

<style>
  :global(body) { margin: 0; font-family: system-ui, sans-serif; line-height: 1.5; }
  main { max-width: 32rem; margin: 2rem auto; padding: 0 1.5rem; }
  fieldset { margin: 1.5rem 0; padding: 0 1rem 1rem; border: 1px solid #767676; border-radius: 0.5rem; }
  legend { padding: 0 0.5rem; font-weight: 600; }
  label { display: block; margin-top: 1rem; }
  input { box-sizing: border-box; width: 100%; padding: 0.75rem; font: inherit; border: 1px solid #767676; border-radius: 0.25rem; }
  input[aria-invalid='true'] { border-color: #b00020; }
  .hint { margin: 0.25rem 0 0; color: #b00020; }
  .note { margin: 0.25rem 0 0; }
  button { width: 100%; padding: 1rem; font: inherit; font-weight: 600; color: #fff; background: #1a1a1a; border: 0; border-radius: 0.5rem; cursor: pointer; }
  svg { display: block; width: 100%; max-width: 24rem; margin: 0 auto; }
</style>
