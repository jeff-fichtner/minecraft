package com.jefffichtner.orexray;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.List;

import org.junit.jupiter.api.Test;

class DrawOrderTest
{
	record Ore(String name, int priority, long distanceSq)
	{
	}

	private static List<String> names(List<Ore> ores)
	{
		return ores.stream().map(Ore::name).toList();
	}

	@Test
	void RareOresComeBeforeNearerCommonOnes()
	{
		List<Ore> ores = List.of(new Ore("coal-near", 6, 1), new Ore("diamond-far", 0, 4000), new Ore("iron-mid", 4, 100));
		assertEquals(List.of("diamond-far", "iron-mid", "coal-near"), names(DrawOrder.pick(ores, Ore::priority, Ore::distanceSq, 10)));
	}

	@Test
	void NearerComesFirstWithinTheSameRarity()
	{
		List<Ore> ores = List.of(new Ore("coal-far", 6, 900), new Ore("coal-near", 6, 4), new Ore("coal-mid", 6, 50));
		assertEquals(List.of("coal-near", "coal-mid", "coal-far"), names(DrawOrder.pick(ores, Ore::priority, Ore::distanceSq, 10)));
	}

	@Test
	void TheLimitDropsTheCommonestFarthestOres()
	{
		List<Ore> ores = List.of(new Ore("coal-far", 6, 900), new Ore("diamond", 0, 5000), new Ore("coal-near", 6, 4));
		assertEquals(List.of("diamond", "coal-near"), names(DrawOrder.pick(ores, Ore::priority, Ore::distanceSq, 2)));
	}

	@Test
	void FewerItemsThanTheLimitAreAllKept()
	{
		List<Ore> ores = List.of(new Ore("a", 1, 1));
		assertEquals(1, DrawOrder.pick(ores, Ore::priority, Ore::distanceSq, 4000).size());
	}
}
