// Lets Node run Deno-style Edge Function code in tests:
// maps `npm:@supabase/supabase-js@2` to the package in node_modules.
export async function resolve(specifier, context, next) {
  if (specifier.startsWith('npm:')) {
    const bare = specifier.slice(4).replace(/^(@[^/]+\/[^@/]+|[^@/]+)@[^/]+/, '$1')
    return next(bare, context)
  }
  return next(specifier, context)
}
