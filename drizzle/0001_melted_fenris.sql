CREATE INDEX `bookings_trip_id_idx` ON `bookings` (`trip_id`);--> statement-breakpoint
CREATE INDEX `days_trip_id_idx` ON `days` (`trip_id`);--> statement-breakpoint
CREATE INDEX `guide_entries_trip_id_idx` ON `guide_entries` (`trip_id`);--> statement-breakpoint
CREATE INDEX `notes_trip_id_idx` ON `notes` (`trip_id`);--> statement-breakpoint
CREATE INDEX `places_stop_id_idx` ON `places` (`stop_id`);--> statement-breakpoint
CREATE INDEX `revisions_trip_id_id_idx` ON `revisions` (`trip_id`,`id`);--> statement-breakpoint
CREATE INDEX `stops_day_id_idx` ON `stops` (`day_id`);