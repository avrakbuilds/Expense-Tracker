import { z } from 'zod'

// Zod otherwise probes for eval, which the Content Security Policy blocks and reports.
// Imported first in main.tsx because schemas read this when they are created.
z.config({ jitless: true })
