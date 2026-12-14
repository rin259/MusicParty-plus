<template>
  <svg aria-hidden="true" class="like-burst pointer-events-none absolute inset-0 z-[55] h-full w-full text-accent" viewBox="0 0 100 100" fill="none">
    <g v-for="angle in [0, 90, 180, 270]" :key="angle" :transform="`rotate(${angle} 50 50)`">
      <path class="ray" d="M50 50L4 4" />
      <path class="corner" d="M4 10V4H10" />
    </g>
  </svg>
</template>

<style scoped>
.like-burst path { stroke: currentColor; stroke-width: 1px; vector-effect: non-scaling-stroke; }
.ray { transform-box: fill-box; animation: cast 480ms var(--mp-settle) both; }
.corner { animation: land 260ms 210ms var(--mp-blend) both; }
@keyframes cast {
  0% { clip-path: inset(100% 0 0 100%) fill-box; }
  46% { clip-path: inset(0) fill-box; animation-timing-function:var(--mp-blend); }
  100% { clip-path: inset(0 100% 100% 0) fill-box; }
}
@keyframes land {
  0%, 100% { opacity: 0; }
  25% { opacity: 1; }
}
</style>
