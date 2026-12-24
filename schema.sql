CREATE TABLE IF NOT EXISTS cooks (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  specialty TEXT NOT NULL,
  city TEXT NOT NULL,
  neighborhood TEXT NOT NULL DEFAULT '',
  pickup_address TEXT NOT NULL,
  email TEXT NOT NULL,
  permit TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  interac TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS dishes (
  id SERIAL PRIMARY KEY,
  cook_id INTEGER NOT NULL REFERENCES cooks(id),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_cents INTEGER NOT NULL CHECK (price_cents > 0),
  available BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  cook_id INTEGER NOT NULL REFERENCES cooks(id),
  public_token TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  pickup_at TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  total_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new','accepted','ready','done','refused')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS order_items (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0)
);

-- Version 2 : comptes, photos, étiquettes, ingrédients. Ajouts seulement : aucune donnée n'est effacée.
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('client','cook','admin')),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS photos (
  id SERIAL PRIMARY KEY,
  mime TEXT NOT NULL,
  data BYTEA NOT NULL
);
ALTER TABLE cooks ALTER COLUMN token DROP NOT NULL;
ALTER TABLE cooks ADD COLUMN IF NOT EXISTS user_id INTEGER UNIQUE REFERENCES users(id);
ALTER TABLE cooks ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '';
ALTER TABLE cooks ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE cooks ADD COLUMN IF NOT EXISTS photo_id INTEGER REFERENCES photos(id);
ALTER TABLE cooks ADD COLUMN IF NOT EXISTS approved BOOLEAN NOT NULL DEFAULT FALSE;
-- Les cuisiniers ajoutés par l'admin dans la version 1 étaient déjà vérifiés.
UPDATE cooks SET approved = TRUE WHERE user_id IS NULL AND token IS NOT NULL;
ALTER TABLE dishes ADD COLUMN IF NOT EXISTS ingredients TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE dishes ADD COLUMN IF NOT EXISTS photo_id INTEGER REFERENCES photos(id);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS client_id INTEGER REFERENCES users(id);

-- Version 3 : mot de passe oublié et acceptation des conditions.
ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);

-- Version 4 : vérification des cuisiniers, signalements, avis, journal d'administration.
ALTER TABLE cooks ADD COLUMN IF NOT EXISTS training TEXT NOT NULL DEFAULT '';
ALTER TABLE cooks ADD COLUMN IF NOT EXISTS permit_expires TEXT NOT NULL DEFAULT '';
ALTER TABLE cooks ADD COLUMN IF NOT EXISTS permit_doc_id INTEGER REFERENCES photos(id);
ALTER TABLE cooks ADD COLUMN IF NOT EXISTS paused BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE cooks ADD COLUMN IF NOT EXISTS review_note TEXT NOT NULL DEFAULT '';
ALTER TABLE photos ADD COLUMN IF NOT EXISTS private BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE IF NOT EXISTS reports (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id),
  kind TEXT NOT NULL,
  details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  resolution TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS reviews (
  order_id INTEGER PRIMARY KEY REFERENCES orders(id),
  cook_id INTEGER NOT NULL REFERENCES cooks(id),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit_log (
  id SERIAL PRIMARY KEY,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Version 5 : horaires, quantités par jour, annulations, allergènes, blocage et suppression de compte.
ALTER TABLE cooks ADD COLUMN IF NOT EXISTS pickup_days INTEGER[] NOT NULL DEFAULT '{0,1,2,3,4,5,6}';
ALTER TABLE cooks ADD COLUMN IF NOT EXISTS pickup_from TEXT NOT NULL DEFAULT '10:00';
ALTER TABLE cooks ADD COLUMN IF NOT EXISTS pickup_to TEXT NOT NULL DEFAULT '20:00';
ALTER TABLE dishes ADD COLUMN IF NOT EXISTS daily_qty INTEGER CHECK (daily_qty > 0);
ALTER TABLE dishes ADD COLUMN IF NOT EXISTS allergens TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE dishes ADD COLUMN IF NOT EXISTS allergens_declared BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS dish_id INTEGER REFERENCES dishes(id);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_by TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancel_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS blocked BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
-- La limite par jour est vérifiée dans la base : le plat est verrouillé, donc deux commandes simultanées ne la dépassent pas.
CREATE OR REPLACE FUNCTION check_daily_qty() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE lim INTEGER; used INTEGER;
BEGIN
  SELECT daily_qty INTO lim FROM dishes WHERE id = NEW.dish_id FOR UPDATE;
  IF lim IS NULL THEN RETURN NEW; END IF;
  SELECT coalesce(sum(i.qty), 0) INTO used FROM order_items i JOIN orders o ON o.id = i.order_id
    WHERE i.dish_id = NEW.dish_id AND o.status <> 'refused'
    AND left(o.pickup_at, 10) = (SELECT left(pickup_at, 10) FROM orders WHERE id = NEW.order_id);
  IF used + NEW.qty > lim THEN RAISE EXCEPTION 'QUANTITE:%:%', NEW.dish_id, greatest(lim - used, 0); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS order_items_daily_qty ON order_items;
CREATE TRIGGER order_items_daily_qty BEFORE INSERT ON order_items FOR EACH ROW EXECUTE FUNCTION check_daily_qty();
