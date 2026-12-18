-- Run in the project and location of the linked Vietnam Places Insights listing.
-- The radius is a pilot footprint around central Hanoi, not a city boundary.
WITH pilot_areas AS (
  SELECT 'hanoi-central-5km' AS geo_id, ST_GEOGPOINT(105.8523, 21.0287) AS geo
)
SELECT
  geo_id AS pilot_area,
  place_count AS future_opening_lodging_count
FROM `places_insights___vn`.PLACES_COUNT_V2(
  TABLE pilot_areas,
  JSON_OBJECT(
    'geography_radius', 5000,
    'types', ['lodging', 'hotel', 'resort_hotel'],
    'business_status', ['FUTURE_OPENING']
  )
);
