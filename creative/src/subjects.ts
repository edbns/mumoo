/**
 * What a library picture mainly shows, and how it was shot (`netlify/lib/subjects.mjs`, which a test keeps the same). The Director mixes a
 * reel by them: never one subject twice running, never one angle three times running, opening wide when it can.
 */
export const SUBJECTS = [
  'artist_stage', 'crowd_party', 'dancers', 'people_fashion', 'vehicles', 'city_street', 'nature', 'objects_detail', 'abstract_neon',
  'animals', 'action_sports', 'other',
] as const;
export type Subject = (typeof SUBJECTS)[number];
export const ANGLES = ['aerial', 'wide', 'medium', 'close-up'] as const;
export type Angle = (typeof ANGLES)[number];

export const SUBJECT_NAMES: Record<Subject, string> = {
  artist_stage: 'Artist & stage', crowd_party: 'Crowd & party', dancers: 'Dancers', people_fashion: 'People & fashion', vehicles: 'Vehicles',
  city_street: 'City & street', nature: 'Nature', objects_detail: 'Objects & detail', abstract_neon: 'Abstract & neon', animals: 'Animals',
  action_sports: 'Action & sports', other: 'Other',
};
export const ANGLE_NAMES: Record<Angle, string> = { aerial: 'Aerial', wide: 'Wide', medium: 'Medium', 'close-up': 'Close-up' };

export const isSubject = (value: unknown): value is Subject => typeof value === 'string' && (SUBJECTS as readonly string[]).includes(value);
export const isAngle = (value: unknown): value is Angle => typeof value === 'string' && (ANGLES as readonly string[]).includes(value);
