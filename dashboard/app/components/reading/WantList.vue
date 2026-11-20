<script setup lang="ts">
import type { Book } from '~~/shared/types/books'

// Books the user wants to read, each opening its page.
defineProps<{ books: Book[] }>()
</script>

<template>
  <p v-if="!books.length" class="m-0 text-[13px] text-muted-foreground">Nothing on the list. Search above and press Want.</p>
  <ul v-else class="want">
    <li v-for="b in books" :key="b.id">
      <NuxtLink :to="`/reading/books/${b.id}`">
        <span class="cv"><ImgTile :src="b.cover ?? null" :letter="b.title" /></span>
        <span class="nm"><b>{{ b.title }}</b><small>{{ b.authors.join(', ') || 'Unknown author' }}</small></span>
        <small class="fmt">{{ b.source === 'kavita' ? 'Kavita' : 'Physical' }}</small>
      </NuxtLink>
    </li>
  </ul>
</template>

<style scoped>
.want { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.want a { display: grid; grid-template-columns: 28px minmax(0, 1fr) auto; gap: 10px; align-items: center; color: inherit; text-decoration: none; }
.cv { width: 28px; height: 40px; display: block; }
.nm { display: flex; flex-direction: column; min-width: 0; }
.nm b { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
small { color: var(--text-muted); font-size: 12px; }
.want a:hover b { text-decoration: underline; }
</style>
