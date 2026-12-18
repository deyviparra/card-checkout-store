-- Runs once, when the container's data volume is created: a second database for the tests,
-- so running them never empties the data you use while developing.
CREATE DATABASE checkout_test;
