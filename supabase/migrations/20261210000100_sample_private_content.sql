-- Sample members-only content so the private dashboard has something to show.
-- Edit or delete these rows in Supabase > Table Editor > private_content.
insert into public.private_content (slug, title, category, summary, body, sort_order)
values
  (
    'welcome',
    'Welcome to the House',
    'Letter',
    'A short note for new members on what to expect.',
    'Thank you for joining us. This space is shared with a small number of invited members. Everything here is private: please do not forward links or screenshots. New material is added quietly; return whenever you like.',
    10
  ),
  (
    'the-collection',
    'The Collection',
    'Preview',
    'An early look at the pieces currently in preparation.',
    'The first collection is being finalized. Members will see each piece here before it is shown anywhere else, along with notes on its materials and making.',
    20
  ),
  (
    'house-calendar',
    'House Calendar',
    'Schedule',
    'Private viewings and member evenings for the coming season.',
    'Dates for private viewings will be posted here first. Each evening is limited in size; members are notified by email when booking opens.',
    30
  )
on conflict (slug) do nothing;
