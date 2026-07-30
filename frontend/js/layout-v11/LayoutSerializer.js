// Phase 5+: project serializer for V11 layout state and migration support.
export function serializeLayoutV11(state) {
  return {
    layoutVersion: 11,
    roofs: state?.roofs || []
  };
}
