import { z } from 'zod';

export const databaseUrl = z.url({ protocol: /^postgres(?:ql)?$/, hostname: /^127\.0\.0\.1$/ });
