-- Run in the project and location of the linked Vietnam Places Insights listing.
-- Counts reflect the December 2026 snapshot, which must be available in the linked listing.
-- Each market is a 5 km pilot circle centered on a selected local area.
-- Set FALSE to include the 18 additional pilot circles.
DECLARE priority_only BOOL DEFAULT TRUE;

WITH market_centers AS (
  SELECT 'hanoi-central-5km' AS geo_id, ST_GEOGPOINT(105.8523, 21.0287) AS geo, TRUE AS is_priority
  UNION ALL SELECT 'sapa-central-5km', ST_GEOGPOINT(103.8438, 22.3364), TRUE
  UNION ALL SELECT 'danang-central-5km', ST_GEOGPOINT(108.2208, 16.0719), TRUE
  UNION ALL SELECT 'hoian-central-5km', ST_GEOGPOINT(108.3282, 15.8774), TRUE
  UNION ALL SELECT 'hcmc-central-5km', ST_GEOGPOINT(106.7009, 10.7764), TRUE
  UNION ALL SELECT 'phuquoc-duongdong-5km', ST_GEOGPOINT(103.9598, 10.2167), TRUE
  UNION ALL SELECT 'halong-bai-chay-5km', ST_GEOGPOINT(107.0518, 20.9581), FALSE
  UNION ALL SELECT 'catba-town-5km', ST_GEOGPOINT(107.0473, 20.7255), FALSE
  UNION ALL SELECT 'ninhbinh-tamcoc-5km', ST_GEOGPOINT(105.9371, 20.2168), FALSE
  UNION ALL SELECT 'maichau-ban-lac-5km', ST_GEOGPOINT(105.0771, 20.6551), FALSE
  UNION ALL SELECT 'mocchau-central-5km', ST_GEOGPOINT(104.6462, 20.8432), FALSE
  UNION ALL SELECT 'dongvan-old-quarter-5km', ST_GEOGPOINT(105.3614, 23.2778), FALSE
  UNION ALL SELECT 'samson-beach-5km', ST_GEOGPOINT(105.9002, 19.7454), FALSE
  UNION ALL SELECT 'vinh-central-5km', ST_GEOGPOINT(105.6813, 18.6796), FALSE
  UNION ALL SELECT 'donghoi-central-5km', ST_GEOGPOINT(106.6260, 17.4689), FALSE
  UNION ALL SELECT 'hue-central-5km', ST_GEOGPOINT(107.5909, 16.4673), FALSE
  UNION ALL SELECT 'quynhon-central-5km', ST_GEOGPOINT(109.2297, 13.7820), FALSE
  UNION ALL SELECT 'nhatrang-central-5km', ST_GEOGPOINT(109.1965, 12.2382), FALSE
  UNION ALL SELECT 'camranh-bai-dai-5km', ST_GEOGPOINT(109.1831, 12.0721), FALSE
  UNION ALL SELECT 'dalat-central-5km', ST_GEOGPOINT(108.4380, 11.9425), FALSE
  UNION ALL SELECT 'muine-ham-tien-5km', ST_GEOGPOINT(108.2200, 10.9507), FALSE
  UNION ALL SELECT 'vungtau-back-beach-5km', ST_GEOGPOINT(107.0913, 10.3365), FALSE
  UNION ALL SELECT 'cantho-ninh-kieu-5km', ST_GEOGPOINT(105.7864, 10.0332), FALSE
  UNION ALL SELECT 'chaudoc-central-5km', ST_GEOGPOINT(105.1162, 10.7081), FALSE
),
pilot_areas AS (
  SELECT geo_id, geo
  FROM market_centers
  WHERE NOT priority_only OR is_priority
)
SELECT
  '2026-12' AS snapshot_month,
  geo_id AS pilot_area,
  place_count AS future_opening_lodging_count
FROM `places_insights___vn`.PLACES_COUNT_V2(
  TABLE pilot_areas,
  JSON_OBJECT(
    'snapshot_date', '2026-12',
    'geography_radius', 5000,
    'types', ['lodging', 'hotel', 'resort_hotel'],
    'business_status', ['FUTURE_OPENING']
  )
)
ORDER BY pilot_area;
