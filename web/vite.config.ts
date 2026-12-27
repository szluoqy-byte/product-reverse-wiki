import {defineConfig} from 'vite'

export default defineConfig({
  build:{
    rolldownOptions:{
      onwarn(warning, warn) {
        // This is a browser-only build. Dependencies also target React Server Components.
        if(warning.code==='MODULE_LEVEL_DIRECTIVE' && warning.message.includes('"use client"')
          && warning.message.includes('node_modules/'))return
        warn(warning)
      }
    }
  }
})
