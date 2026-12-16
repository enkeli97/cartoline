<script lang="ts">
  let { title, wiki, commons, caption }: { title: string; wiki: string | null; commons: string | null; caption?: string } = $props();
</script>

<div class="img-frame">
  <div class="img-placeholder">
    <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" opacity="0.55" aria-hidden="true">
      <path d="M12 2a4 4 0 0 0-4 4c0 1.4.7 2.6 1.8 3.3C8.5 9.1 7.3 9 6 9a4 4 0 1 0 3.6 5.7C9.4 17.1 8.7 19.4 7.4 21.5l1.7 1c1.6-2.6 2.5-5.5 2.7-8.5.6 1.8 2.3 3 4.2 3a4 4 0 1 0 0-8c-1.3 0-2.5.1-3.8.3A4 4 0 0 0 12 2z" />
    </svg>
    <span>{title}</span>
  </div>
  <img data-wiki={wiki ?? ""} data-commons={commons ?? ""} data-cap={caption ?? title} alt={title} referrerpolicy="no-referrer" />
</div>
