CREATE TABLE IF NOT EXISTS identity.user_profiles (
  user_id    uuid NOT NULL REFERENCES identity.users (id),
  profile_id uuid NOT NULL REFERENCES identity.profiles (id),
  PRIMARY KEY (user_id, profile_id)
);

INSERT INTO identity.user_profiles (user_id, profile_id)
SELECT id, profile_id
FROM identity.users
WHERE profile_id IS NOT NULL
ON CONFLICT DO NOTHING;
