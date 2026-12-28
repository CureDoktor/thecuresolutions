'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { TeamStore, type CityTeam, type TeamState } from './store';
import { supabaseBackend } from './supabase';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** One store for the whole page. It connects only in the browser, and only if a team database is configured. */
export const team = new TeamStore(url && publishableKey ? () => supabaseBackend(url, publishableKey) : null);

export const useTeam = (): TeamState => useSyncExternalStore(team.subscribe, team.getSnapshot, team.getServerSnapshot);

const NOT_LOADED: CityTeam = { loaded: false, tracking: {}, notes: {} };

/** A city's tracking, kept loaded and live for as long as the calling component is on screen. */
export function useCityTeam(city: string): CityTeam {
  const state = useTeam();
  useEffect(() => team.watch(city), [city]);
  return state.cities[city] ?? NOT_LOADED;
}
