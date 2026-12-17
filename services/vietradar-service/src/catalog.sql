WITH regions AS (SELECT * FROM UNNEST([
  STRUCT('Sa Pa' AS market, ST_GEOGPOINT(103.844,22.337) AS center, 7000 AS radius_m),
  STRUCT('Hà Nội', ST_GEOGPOINT(105.852,21.029), 12000),
  STRUCT('Đà Nẵng', ST_GEOGPOINT(108.224,16.068), 12000),
  STRUCT('Hội An', ST_GEOGPOINT(108.33,15.881), 10000),
  STRUCT('TP.HCM', ST_GEOGPOINT(106.7,10.776), 15000),
  STRUCT('Phú Quốc', ST_GEOGPOINT(103.958,10.232), 33000)
])),
hotels AS (
  SELECT market, id AS overture_id, names.primary AS hotel_name, basic_category AS category,
    addresses.list[SAFE_OFFSET(0)].element.freeform AS address,
    phones.list[SAFE_OFFSET(0)].element AS phone,
    websites.list[SAFE_OFFSET(0)].element AS website, geometry,
    REGEXP_REPLACE(NORMALIZE_AND_CASEFOLD(names.primary, NFKC), r'[^\p{L}\p{N}]', '') AS name_key
  FROM `bigquery-public-data.overture_maps.place` CROSS JOIN regions
  WHERE basic_category IN ('hotel','resort','hotel_resort','boutique_hotel','luxury_hotel')
    AND (ST_DWITHIN(geometry, ST_GEOGPOINT(103.844,22.337), 7000)
      OR ST_DWITHIN(geometry, ST_GEOGPOINT(105.852,21.029), 12000)
      OR ST_DWITHIN(geometry, ST_GEOGPOINT(108.224,16.068), 12000)
      OR ST_DWITHIN(geometry, ST_GEOGPOINT(108.33,15.881), 10000)
      OR ST_DWITHIN(geometry, ST_GEOGPOINT(106.7,10.776), 15000)
      OR ST_DWITHIN(geometry, ST_GEOGPOINT(103.958,10.232), 33000))
    AND ST_DISTANCE(geometry,center)<=radius_m
  QUALIFY ROW_NUMBER() OVER (PARTITION BY id ORDER BY ST_DISTANCE(geometry,center),market)=1
),
osm AS (
  SELECT geometry, /*OSM_URL*/ AS url,
    REGEXP_REPLACE(NORMALIZE_AND_CASEFOLD(
      (SELECT value FROM UNNEST(all_tags) WHERE key='name'), NFKC), r'[^\p{L}\p{N}]', '') AS name_key,
    (SELECT IF(COUNT(DISTINCT value)=1 AND LOGICAL_AND(REGEXP_CONTAINS(value, r'^[1-9][0-9]*$')),
               SAFE_CAST(MAX(value) AS INT64), NULL)
     FROM UNNEST(all_tags) WHERE key IN ('rooms','capacity:rooms')) AS rooms
  FROM `bigquery-public-data.geo_openstreetmap.planet_features`
  WHERE EXISTS (SELECT 1 FROM UNNEST(all_tags) WHERE key='tourism' AND value IN ('hotel','resort'))
    -- Constant polygons cover each radius, the matching tolerance and chord error.
    AND (ST_INTERSECTS(geometry, ST_BUFFER(ST_GEOGPOINT(103.844,22.337), 7221, 16))
      OR ST_INTERSECTS(geometry, ST_BUFFER(ST_GEOGPOINT(105.852,21.029), 12271, 16))
      OR ST_INTERSECTS(geometry, ST_BUFFER(ST_GEOGPOINT(108.224,16.068), 12271, 16))
      OR ST_INTERSECTS(geometry, ST_BUFFER(ST_GEOGPOINT(108.33,15.881), 10251, 16))
      OR ST_INTERSECTS(geometry, ST_BUFFER(ST_GEOGPOINT(106.7,10.776), 15301, 16))
      OR ST_INTERSECTS(geometry, ST_BUFFER(ST_GEOGPOINT(103.958,10.232), 33481, 16)))
),
-- Count all candidates before rejecting conflicts, including features with missing room data.
candidates AS (
  SELECT h.*, o.rooms, o.url,
    COUNT(*) OVER (PARTITION BY h.overture_id) AS features,
    COUNT(*) OVER (PARTITION BY o.url) AS properties
  FROM hotels h LEFT JOIN osm o
    ON h.name_key != '' AND h.name_key=o.name_key AND ST_DWITHIN(h.geometry,o.geometry,150)
),
resolved AS (
  SELECT *, features=1 AND properties=1 AND url IS NOT NULL AND rooms BETWEEN 1 AND 2147483647 AS trusted
  FROM candidates
  QUALIFY ROW_NUMBER() OVER (PARTITION BY overture_id ORDER BY url)=1
)
SELECT market, hotel_name, category, address, phone, website,
  ST_Y(geometry) AS latitude, ST_X(geometry) AS longitude,
  CONCAT(hotel_name, ' ', market) AS entity_keyword, overture_id,
  COUNT(*) OVER (PARTITION BY market) AS matching_records,
  IF(trusted,rooms,NULL) AS room_count, IF(trusted,url,NULL) AS room_count_source_url,
  CAST(NULL AS DATE) AS first_seen
FROM resolved
