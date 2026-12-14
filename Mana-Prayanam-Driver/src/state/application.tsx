import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

/**
 * The driver's registration answers, shared by the checklist, the chat and the card screens.
 * Held in memory only for this preview: nothing is saved to the phone or sent to a server yet.
 */
export type Vehicle = 'auto' | 'bike';
export type Application = {
  name: string;
  mobile: string;
  city: string;
  vehicle: Vehicle | '';
  vehicleNumber: string;
  licence: string;
};

const EMPTY: Application = { name: '', mobile: '', city: '', vehicle: '', vehicleNumber: '', licence: '' };

type Ctx = { app: Application; update: (patch: Partial<Application>) => void; reset: () => void };
const ApplicationContext = createContext<Ctx | null>(null);

export function ApplicationProvider({ children }: { children: ReactNode }) {
  const [app, setApp] = useState<Application>(EMPTY);
  const value = useMemo<Ctx>(() => ({
    app,
    update: patch => setApp(prev => ({ ...prev, ...patch })),
    reset: () => setApp(EMPTY),
  }), [app]);
  return <ApplicationContext.Provider value={value}>{children}</ApplicationContext.Provider>;
}

export function useApplication() {
  const ctx = useContext(ApplicationContext);
  if (!ctx) throw new Error('useApplication must be used inside ApplicationProvider');
  return ctx;
}

/** Which checklist steps are finished. */
export function progressOf(app: Application) {
  const details = !!(app.name && app.mobile && app.city && app.vehicle);
  const vehicleNumber = !!app.vehicleNumber;
  const licence = !!app.licence;
  const done = [details, vehicleNumber, licence].filter(Boolean).length;
  return { details, vehicleNumber, licence, done, total: 3, complete: done === 3 };
}

// ---- Checks, shared so the chat and the cards agree ----

export const isName = (v: string) => v.trim().length >= 2;
export const isMobile = (v: string) => /^[6-9]\d{9}$/.test(v);
/** Indian vehicle number, e.g. AP 39 AB 1234 (spaces optional). */
export const isVehicleNumber = (v: string) => /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/.test(compact(v));
/** Indian driving licence, e.g. AP39 2019 0012345: state, RTO, year, 7 digits. */
export const isLicence = (v: string) => /^[A-Z]{2}\d{2}(19|20)\d{2}\d{7}$/.test(compact(v));
export const compact = (v: string) => v.toUpperCase().replace(/[\s-]/g, '');
