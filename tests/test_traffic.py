import unittest, math, csv, json, re, sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from traffic import *

class Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.nodes,cls.edges=read_roads()
        cls.obs={r['id']:r['obs'] for r in cls.edges}
        data=(ROOT/'out/Chicago.html').read_text(encoding='utf8')
        cls.demo=json.loads(re.search(r'const D=(.+);\nconst \$=',data).group(1))
        cls.v=dict(zip([e['id'] for e in cls.edges],cls.demo['states'][50]['prediction']))
    def test_data(self):
        self.assertEqual((len(self.nodes),len(self.edges),len(core(self.edges))),(515,1000,392))
        self.assertEqual(sum(bool(x) for x in self.obs.values()),305)
        self.assertEqual(self.demo['edges'],self.edges)
    def test_positive_only(self):
        self.assertIsNone(route(self.edges,'187','487',self.obs))
        self.assertEqual(route(self.edges,'9','70',self.obs)['ids'],[178,177,107,108])
    def test_path(self):
        fast=route(self.edges,'187','487',self.v);short=route(self.edges,'187','487',self.v,'distance')
        self.assertAlmostEqual(fast['minutes'],33.913,places=3)
        self.assertAlmostEqual(short['minutes'],41.659,places=3)
        self.assertGreater(fast['km'],short['km'])
        self.assertEqual(len(fast['ids']),16)
    def test_incident(self):
        r=route(self.edges,'187','487',self.v,blocked={397})
        self.assertNotIn(397,r['ids']);self.assertAlmostEqual(r['minutes'],53.071,places=3)
    def test_identity(self):
        self.assertEqual(route(self.edges,'187','187',self.v)['minutes'],0)
    def test_directed(self):
        e=[dict(id=1,u='a',v='b',km=1)]
        self.assertIsNone(route(e,'b','a',{1:70}))
        for s in [0,-1,math.nan,None]:self.assertIsNone(route(e,'a','b',{1:s}))
    def test_cases(self):
        m=self.demo['model']
        self.assertEqual((m['train'],m['test']),(1007000,143000))
        self.assertLess(m['scores']['mae'],m['naive']['mae'])
        self.assertEqual(len(self.demo['states']),144)
        self.assertTrue(all(len(s['speeds'])==len(s['prediction'])==1000 for s in self.demo['states']))
    def test_compare(self):
        for a,b in [('7','323'),('487','187'),('177','392'),('421','405'),('434','74')]:
            best=route(self.edges,a,b,self.v);s=route(self.edges,a,b,self.v,'distance')
            self.assertLessEqual(best['minutes'],s['minutes']+1e-8)
            self.assertLessEqual(s['km'],best['km']+1e-8)
    def test_correction(self):
        batch={(1,0):33,(2,0):25};replay={(1,0):12.345,(1,1):18}
        merged={**batch,**replay}
        self.assertEqual(len(merged),3);self.assertEqual(merged[1,0],12.345)
if __name__=='__main__':unittest.main()
