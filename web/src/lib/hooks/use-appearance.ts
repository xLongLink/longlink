import { createContext } from 'react';

import { type Appearance, defaultAppearance } from '@/lib/appearance';

export const AppearanceContext = createContext<Appearance>(defaultAppearance);
