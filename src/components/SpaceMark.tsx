/** A space's calendar mark: circle, square or diamond in the space's color; hollow when cancelled. Decorative: the name is always in text. */
export function SpaceMark({ spaceId, cancelled, large }: { spaceId: string; cancelled?: boolean; large?: boolean }) {
  return <span aria-hidden="true" className="space-mark" data-space={spaceId} data-cancelled={cancelled || undefined} data-large={large || undefined} />;
}
