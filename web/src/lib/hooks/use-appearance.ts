import { createContext } from 'react';
import { defaultAppearance, type Appearance } from '@/lib/appearance';

export const AppearanceContext = createContext<Appearance>(defaultAppearance);
