import { createContext, ReactNode, use, useState } from 'react';

import { Look, Member, you as billie } from '@/data/members';
import { findSpot } from '@/data/spots';
import { Feel, Swim, swims as loggedSwims } from '@/data/swims';
import { today } from '@/data/tides';

/** A swim that is still being filled in, one step at a time. */
export type Draft = { spot: string; metres: number; seconds: number; feel: Feel; crew: string[]; note: string };

const emptyDraft: Draft = {
  spot: 'pilot-beach',
  metres: 1800,
  seconds: 36 * 60,
  feel: 'glassy',
  crew: ['hamish'],
  note: '',
};

type Club = {
  you: Member;
  changeLook: (look: Partial<Look>) => void;
  swims: Swim[];
  draft: Draft;
  changeDraft: (changes: Partial<Draft>) => void;
  /** Starts the draft at a spot, with its usual distance and an easy pace. */
  chooseSpot: (id: string) => void;
  /** Adds the draft to your swims and returns its id. */
  saveDraft: () => string;
  /** The meets you have said yes to. */
  going: string[];
  toggleGoing: (meet: string) => void;
};

const ClubContext = createContext<Club | null>(null);

export function ClubProvider({ children }: { children: ReactNode }) {
  const [look, setLook] = useState<Partial<Look>>({});
  const [swims, setSwims] = useState(loggedSwims);
  const [draft, setDraft] = useState(emptyDraft);
  const [going, setGoing] = useState<string[]>([]);

  const changeDraft = (changes: Partial<Draft>) => setDraft((current) => ({ ...current, ...changes }));

  const chooseSpot = (id: string) => {
    const metres = id === 'old-baths' ? 800 : findSpot(id)!.distance;
    changeDraft({ spot: id, metres, seconds: metres * 1.2 });
  };

  const saveDraft = () => {
    const id = String(swims.length + 1);
    setSwims([...swims, { ...draft, id, date: today, water: 22, note: draft.note.trim() || undefined }]);
    setDraft(emptyDraft);
    return id;
  };

  const toggleGoing = (meet: string) =>
    setGoing((current) => (current.includes(meet) ? current.filter((id) => id !== meet) : [...current, meet]));

  const club: Club = {
    you: { ...billie, ...look, swims: swims.length },
    changeLook: (changes) => setLook((current) => ({ ...current, ...changes })),
    swims,
    draft,
    changeDraft,
    chooseSpot,
    saveDraft,
    going,
    toggleGoing,
  };

  return <ClubContext value={club}>{children}</ClubContext>;
}

export function useClub() {
  const club = use(ClubContext);
  if (!club) throw new Error('useClub needs a ClubProvider above it');
  return club;
}
