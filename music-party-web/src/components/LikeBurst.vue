<template>
  <svg aria-hidden="true" class="like-burst pointer-events-none absolute inset-0 z-[55] h-full w-full text-accent" viewBox="0 0 100 100" fill="none">
    <g v-for="angle in [0, 90, 180, 270]" :key="angle" :transform="`rotate(${angle} 50 50)`">
      <path class="ray" d="M50 50L4 4" pathLength="100" stroke="currentColor" stroke-width="2.6" />
      <path class="ray" d="M50 50L4 4" pathLength="100" stroke="white" stroke-width=".7" />
      <path class="corner" d="M4 17V4H17" stroke="currentColor" stroke-width="2.4" />
    </g>
  </svg>
</template>

<style scoped>
.ray { animation: cast 480ms ease-out both; }
.corner { animation: land 240ms 230ms ease-out both; }
@keyframes cast {
  0% { stroke-dasharray: 0 101; }
  50% { stroke-dasharray: 100 101; stroke-dashoffset: 0; }
  100% { stroke-dasharray: 100 101; stroke-dashoffset: -101; }
}
@keyframes land {
  0%, 100% { opacity: 0; }
  25% { opacity: 1; }
}
</style>
