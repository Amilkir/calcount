-- Los alimentos pueden repetir nombre si difieren en porción, calorías o macros.
-- La API rechaza solo el alimento idéntico; el índice único se reemplaza por uno normal.
DROP INDEX "Food_userId_name_key";
CREATE INDEX "Food_userId_name_idx" ON "Food"("userId", "name");
