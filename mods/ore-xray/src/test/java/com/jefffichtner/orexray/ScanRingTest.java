package com.jefffichtner.orexray;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

import org.junit.jupiter.api.Test;

class ScanRingTest
{
	@Test
	void CoversEverySquareChunkInRadius()
	{
		ScanRing ring = new ScanRing(4);
		assertEquals(81, ring.size());

		ring.centreOn(10, -3);
		Set<String> seen = new HashSet<>();
		for (int[] c : ring.next(81))
		{
			seen.add(c[0] + "," + c[1]);
		}
		assertEquals(81, seen.size());
		assertTrue(seen.contains("6,-7"));
		assertTrue(seen.contains("14,1"));
	}

	@Test
	void StartsWithThePlayersOwnChunk()
	{
		ScanRing ring = new ScanRing(2);
		ring.centreOn(5, 5);
		assertArrayEquals(new int[] { 5, 5 }, ring.next(1).get(0));
	}

	@Test
	void HandsOutNearestChunksBeforeFarOnes()
	{
		ScanRing ring = new ScanRing(3);
		ring.centreOn(0, 0);
		List<int[]> all = ring.next(ring.size());
		int previous = 0;
		for (int[] c : all)
		{
			int d = c[0] * c[0] + c[1] * c[1];
			assertTrue(d >= previous, "distance went down");
			previous = d;
		}
	}

	@Test
	void WrapsAroundAfterAFullCycle()
	{
		ScanRing ring = new ScanRing(1);
		ring.centreOn(0, 0);
		ring.next(9);
		assertArrayEquals(new int[] { 0, 0 }, ring.next(1).get(0));
	}

	@Test
	void RestartsFromNearestWhenThePlayerMovesChunk()
	{
		ScanRing ring = new ScanRing(2);
		ring.centreOn(0, 0);
		ring.next(7);
		ring.centreOn(1, 0);
		assertArrayEquals(new int[] { 1, 0 }, ring.next(1).get(0));
	}

	@Test
	void KeepsItsPlaceWhenTheCentreIsUnchanged()
	{
		ScanRing ring = new ScanRing(2);
		ring.centreOn(0, 0);
		int[] first = ring.next(1).get(0);
		ring.centreOn(0, 0);
		int[] second = ring.next(1).get(0);
		assertArrayEquals(new int[] { 0, 0 }, first);
		assertFalse(second[0] == 0 && second[1] == 0, "cycle restarted although the centre did not move");
	}

	@Test
	void InRangeIsASquareAroundTheCentre()
	{
		ScanRing ring = new ScanRing(4);
		ring.centreOn(0, 0);
		assertTrue(ring.inRange(4, -4));
		assertFalse(ring.inRange(5, 0));
		assertFalse(ring.inRange(0, -5));
	}

	@Test
	void RejectsANegativeRadius()
	{
		assertThrows(IllegalArgumentException.class, () -> new ScanRing(-1));
	}
}
