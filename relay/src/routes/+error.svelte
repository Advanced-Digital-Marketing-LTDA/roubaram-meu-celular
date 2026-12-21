<script>
  import { page } from '$app/state';
</script>

<svelte:head>
  <title>{page.status === 404 ? 'Página não encontrada' : 'Algo deu errado'}</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<main>
  <h1>{page.status === 404 ? 'Página não encontrada' : 'Algo deu errado'}</h1>
  {#if page.error?.id}<p>Código do erro: <code>{page.error.id}</code></p>{/if}
  <p><a href="/">Voltar ao início</a></p>
</main>

<style>
  :global(body) { margin: 0; font-family: system-ui, sans-serif; line-height: 1.5; }
  main { max-width: 48rem; margin: 4rem auto; padding: 0 1.5rem; }
</style>
