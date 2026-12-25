import { createContext, ReactNode, use, useState } from 'react';

type Appearance = 'system' | 'light' | 'dark';

type Settings = {
  appearance: Appearance;
  setAppearance: (appearance: Appearance) => void;
  alerts: { conditions: boolean; meets: boolean; crew: boolean };
  toggleAlert: (alert: keyof Settings['alerts']) => void;
};

const SettingsContext = createContext<Settings | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [appearance, setAppearance] = useState<Appearance>('system');
  const [alerts, setAlerts] = useState({ conditions: true, meets: true, crew: false });

  const toggleAlert = (alert: keyof Settings['alerts']) =>
    setAlerts((current) => ({ ...current, [alert]: !current[alert] }));

  return <SettingsContext value={{ appearance, setAppearance, alerts, toggleAlert }}>{children}</SettingsContext>;
}

export function useSettings() {
  const settings = use(SettingsContext);
  if (!settings) throw new Error('useSettings needs a SettingsProvider above it');
  return settings;
}
