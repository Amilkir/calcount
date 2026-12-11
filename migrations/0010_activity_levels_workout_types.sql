-- "Muy activo" deja de existir como nivel de actividad: pasa a "Activo".
UPDATE "Profile" SET "activityLevel" = 'ACTIVE' WHERE "activityLevel" = 'VERY_ACTIVE';

-- Nuevos tipos de entrenamiento: HIIT, Running / Spinning, Funcional / Crossfit,
-- Musculación y Yoga / Pilates. Los tipos anteriores se reasignan al más cercano.
UPDATE "Profile" SET "workoutType" = 'RUNNING' WHERE "workoutType" IN ('WALKING', 'CYCLING', 'SWIMMING');
UPDATE "Profile" SET "workoutType" = 'FUNCTIONAL' WHERE "workoutType" = 'OTHER';
